package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/platform"
	"infinite-canvas/backend/internal/repository"

	"gorm.io/gorm"
)

const creditPolicySettingKey = "credit_policy"

type CreditPolicy struct {
	SignupBonusMicrocredits  int64            `json:"signupBonusMicrocredits"`
	CheckinBonusMicrocredits int64            `json:"checkinBonusMicrocredits"`
	DefaultMultiplierBPS     int64            `json:"defaultMultiplierBasisPoints"`
	ModelMultiplierBPS       map[string]int64 `json:"modelMultiplierBasisPoints"`
}

type PublicCreditPolicy struct {
	SignupBonusMicrocredits  int64                `json:"signupBonusMicrocredits"`
	CheckinBonusMicrocredits int64                `json:"checkinBonusMicrocredits"`
	CheckedInToday           bool                 `json:"checkedInToday"`
	CreditPerYuan            int64                `json:"creditPerYuan"`
	RechargePlans            []PublicRechargePlan `json:"rechargePlans"`
	PricingNotice            PublicPricingNotice  `json:"pricingNotice"`
}

// PublicRechargePlan 是积分中心展示和在线收款订单使用的稳定套餐快照。
// 金额使用分，积分使用微积分，避免前后端浮点换算误差。
type PublicRechargePlan struct {
	ID                  string `json:"id"`
	PriceCents          int64  `json:"priceCents"`
	CreditsMicrocredits int64  `json:"creditsMicrocredits"`
	BonusPercent        int64  `json:"bonusPercent"`
}

type PublicPricingRate struct {
	Channel                      string `json:"channel"`
	Resolution                   string `json:"resolution"`
	PriceCentsPerSecond          int64  `json:"priceCentsPerSecond"`
	CreditsMicrocreditsPerSecond int64  `json:"creditsMicrocreditsPerSecond"`
}

type PublicPricingNotice struct {
	Rates []PublicPricingRate `json:"rates"`
}

const publicCreditPerYuan int64 = 100

var publicRechargePlans = []PublicRechargePlan{
	{ID: "yingxue-10", PriceCents: 1_000, CreditsMicrocredits: 1_000 * CreditScale, BonusPercent: 0},
	{ID: "yingxue-50", PriceCents: 5_000, CreditsMicrocredits: 5_250 * CreditScale, BonusPercent: 5},
	{ID: "yingxue-100", PriceCents: 10_000, CreditsMicrocredits: 11_000 * CreditScale, BonusPercent: 10},
	{ID: "yingxue-200", PriceCents: 20_000, CreditsMicrocredits: 23_000 * CreditScale, BonusPercent: 15},
	{ID: "yingxue-500", PriceCents: 50_000, CreditsMicrocredits: 60_000 * CreditScale, BonusPercent: 20},
	{ID: "yingxue-1000", PriceCents: 100_000, CreditsMicrocredits: 125_000 * CreditScale, BonusPercent: 25},
}

var publicPricingNotice = PublicPricingNotice{Rates: []PublicPricingRate{
	{Channel: "AutoDL ComfyUI H3", Resolution: "480p", PriceCentsPerSecond: 4, CreditsMicrocreditsPerSecond: 400_000},
	{Channel: "AutoDL ComfyUI H3", Resolution: "768p", PriceCentsPerSecond: 7, CreditsMicrocreditsPerSecond: 700_000},
	{Channel: "AutoDL ComfyUI H3", Resolution: "1080p", PriceCentsPerSecond: 12, CreditsMicrocreditsPerSecond: 1_200_000},
	{Channel: "秘塔 H3（MiniMax-H3）", Resolution: "768P", PriceCentsPerSecond: 15, CreditsMicrocreditsPerSecond: 1_500_000},
	{Channel: "秘塔 H3（MiniMax-H3）", Resolution: "2K", PriceCentsPerSecond: 25, CreditsMicrocreditsPerSecond: 2_500_000},
}}

func defaultCreditPolicy() CreditPolicy {
	return CreditPolicy{SignupBonusMicrocredits: 0, CheckinBonusMicrocredits: 0, DefaultMultiplierBPS: 10_000, ModelMultiplierBPS: map[string]int64{}}
}

func validateCreditPolicy(policy CreditPolicy) error {
	if policy.SignupBonusMicrocredits < 0 || policy.CheckinBonusMicrocredits < 0 {
		return BadAuthRequest("注册和签到奖励不能小于 0")
	}
	if policy.SignupBonusMicrocredits > 1_000_000*CreditScale || policy.CheckinBonusMicrocredits > 100_000*CreditScale {
		return BadAuthRequest("积分奖励超出允许范围")
	}
	if policy.DefaultMultiplierBPS <= 0 || policy.DefaultMultiplierBPS > 1_000_000 {
		return BadAuthRequest("默认模型倍率必须在 0.0001-100 之间")
	}
	for modelKey, multiplier := range policy.ModelMultiplierBPS {
		if strings.TrimSpace(modelKey) == "" || multiplier <= 0 || multiplier > 1_000_000 {
			return BadAuthRequest("模型倍率配置无效")
		}
	}
	return nil
}

// 积分策略直接读取数据库，避免关闭赠送后其他实例继续沿用旧额度。
func (s *Service) creditPolicy() (CreditPolicy, error) {
	return creditPolicyWithRepo(s.repo)
}

func creditPolicyWithRepo(repo *repository.Repository) (CreditPolicy, error) {
	setting, err := repo.SystemSetting(creditPolicySettingKey)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return defaultCreditPolicy(), nil
	}
	if err != nil {
		return CreditPolicy{}, err
	}
	var policy CreditPolicy
	if json.Unmarshal([]byte(setting.ValueJSON), &policy) != nil {
		return CreditPolicy{}, errors.New("积分策略配置格式无效")
	}
	if policy.ModelMultiplierBPS == nil {
		policy.ModelMultiplierBPS = map[string]int64{}
	}
	if err := validateCreditPolicy(policy); err != nil {
		return CreditPolicy{}, err
	}
	return policy, nil
}

func (s *Service) AdminCreditPolicy(actor *model.User) (CreditPolicy, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return CreditPolicy{}, err
	}
	return s.creditPolicy()
}

func (s *Service) UpdateCreditPolicy(actor *model.User, policy CreditPolicy) (CreditPolicy, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return CreditPolicy{}, err
	}
	if policy.ModelMultiplierBPS == nil {
		policy.ModelMultiplierBPS = map[string]int64{}
	}
	if err := validateCreditPolicy(policy); err != nil {
		return CreditPolicy{}, err
	}
	encoded, err := json.Marshal(policy)
	if err != nil {
		return CreditPolicy{}, err
	}
	setting := model.SystemSetting{Key: creditPolicySettingKey, ValueJSON: string(encoded), UpdatedBy: actor.ID}
	current, err := s.repo.SystemSetting(creditPolicySettingKey)
	if err == nil {
		setting.CreatedAt = current.CreatedAt
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return CreditPolicy{}, err
	}
	if err := s.repo.SaveSystemSetting(&setting); err != nil {
		return CreditPolicy{}, err
	}
	if err := s.appendAdminAudit(actor, "credit_policy.update", "system_setting", creditPolicySettingKey, "更新积分策略", policy); err != nil {
		return CreditPolicy{}, err
	}
	return policy, nil
}

func (s *Service) ensureSignupBonus(userID string) error {
	return s.ensureSignupBonusWithRepo(s.repo, userID)
}

func (s *Service) ensureSignupBonusWithRepo(repo *repository.Repository, userID string) error {
	// 注册事务中的开关、奖励策略和入账必须使用同一个连接及快照。
	enabled, err := platform.FeatureEnabledWithRepo(repo, FeatureCredits)
	if err != nil || !enabled {
		return err
	}
	policy, err := creditPolicyWithRepo(repo)
	if err != nil || policy.SignupBonusMicrocredits == 0 {
		return err
	}
	_, _, err = repo.GrantCreditsOnce(userID, model.CreditLedgerSignupBonus, policy.SignupBonusMicrocredits, "signup:"+userID, "新用户默认积分")
	return err
}

func (s *Service) CheckinCredits(user *model.User) (*model.CreditAccount, bool, error) {
	if user == nil {
		return nil, false, Unauthorized("请先登录")
	}
	if err := s.RequireFeature(FeatureCredits); err != nil {
		return nil, false, err
	}
	policy, err := s.creditPolicy()
	if err != nil {
		return nil, false, err
	}
	if policy.CheckinBonusMicrocredits == 0 {
		return nil, false, BadAuthRequest("当前未开启签到奖励")
	}
	account, granted, err := s.repo.GrantMonthlyCheckin(user.ID, policy.CheckinBonusMicrocredits, 30*CreditScale, time.Now())
	if errors.Is(err, repository.ErrMonthlyCheckinLimit) {
		return nil, false, BadAuthRequest(err.Error())
	}
	return account, granted, err
}

func (s *Service) publicCreditPolicy(userID string) (PublicCreditPolicy, error) {
	policy, err := s.creditPolicy()
	if err != nil {
		return PublicCreditPolicy{}, err
	}
	reference := "checkin:" + userID + ":" + time.Now().UTC().Format("2006-01-02")
	checked, err := s.repo.CreditLedgerReferenceExists(reference)
	return PublicCreditPolicy{
		SignupBonusMicrocredits:  policy.SignupBonusMicrocredits,
		CheckinBonusMicrocredits: policy.CheckinBonusMicrocredits,
		CheckedInToday:           checked,
		CreditPerYuan:            publicCreditPerYuan,
		RechargePlans:            clonePublicRechargePlans(),
		PricingNotice:            publicPricingNotice,
	}, err
}

func clonePublicRechargePlans() []PublicRechargePlan {
	plans := make([]PublicRechargePlan, len(publicRechargePlans))
	copy(plans, publicRechargePlans)
	return plans
}

// 单价、数量和倍率全程使用整数并向上取整，避免浮点误差造成少扣积分。
func creditAmount(unitPrice int64, quantity int64, multiplierBPS int64) (int64, error) {
	if unitPrice < 0 || quantity <= 0 || multiplierBPS <= 0 {
		return 0, errors.New("积分计费参数无效")
	}
	if unitPrice > (1<<63-1)/quantity {
		return 0, errors.New("积分计费金额溢出")
	}
	base := unitPrice * quantity
	if base > ((1<<63-1)-9_999)/multiplierBPS {
		return 0, errors.New("积分计费金额溢出")
	}
	amount := (base*multiplierBPS + 9_999) / 10_000
	if amount < 0 {
		return 0, fmt.Errorf("积分计费金额无效：%d", amount)
	}
	return amount, nil
}
