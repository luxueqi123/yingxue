package app

import (
	"context"
	"errors"
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type MembershipPlanView struct {
	model.MembershipPlan
	Family             string `json:"family"`
	Currency           string `json:"currency"`
	MonthlyProductID   string `json:"monthlyProductId"`
	QuarterlyProductID string `json:"quarterlyProductId"`
	AnnualProductID    string `json:"annualProductId"`
}

type MembershipView struct {
	MembershipCardsEnabled bool                           `json:"membershipCardsEnabled"`
	Home                   repository.StudioHome          `json:"home"`
	Renewal                *model.MembershipRenewal       `json:"renewal"`
	RenewalProvider        map[string]string              `json:"renewalProvider"`
	Plans                  []MembershipPlanView           `json:"plans"`
	Active                 *model.MembershipPlan          `json:"active"`
	Subscriptions          []model.MembershipSubscription `json:"subscriptions"`
	Lots                   []model.MembershipCreditLot    `json:"lots"`
}

type MembershipPlanRequest struct {
	Name                       string `json:"name"`
	Description                string `json:"description"`
	Version                    int64  `json:"version"`
	Enabled                    bool   `json:"enabled"`
	SortOrder                  int    `json:"sortOrder"`
	MonthlyAmountFen           int64  `json:"monthlyAmountFen"`
	QuarterlyAmountFen         int64  `json:"quarterlyAmountFen"`
	CreditsAtPurchase          bool   `json:"creditsAtPurchase"`
	AnnualAmountFen            int64  `json:"annualAmountFen"`
	MonthlyCreditsMicrocredits int64  `json:"monthlyCreditsMicrocredits"`
	ConcurrentTasks            int    `json:"concurrentTasks"`
	StorageBytes               int64  `json:"storageBytes"`
	CreditGraceDays            int    `json:"creditGraceDays"`
}

func membershipPlanView(plan model.MembershipPlan) MembershipPlanView {
	return MembershipPlanView{MembershipPlan: plan, Family: "creator", Currency: "CNY", MonthlyProductID: model.MembershipProductID(plan.ID, 1), QuarterlyProductID: model.MembershipProductID(plan.ID, 3), AnnualProductID: model.MembershipProductID(plan.ID, 12)}
}

func (s *Service) Membership(actor *model.User) (*MembershipView, error) {
	if actor == nil || actor.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	if err := s.repo.SyncMembership(actor.ID, time.Now().UTC()); err != nil {
		return nil, err
	}
	plans, err := s.membershipPlans(false)
	if err != nil {
		return nil, err
	}
	view := &MembershipView{Plans: plans}
	view.MembershipCardsEnabled, err = s.membershipSalesEnabled()
	if err != nil {
		return nil, err
	}
	view.Home, err = s.repo.StudioHome(actor.ID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	view.Renewal, err = s.repo.LatestRenewal(actor.ID)
	if err != nil {
		return nil, err
	}
	renewalChannel, err := s.renewalChannel("")
	if err != nil {
		return nil, err
	}
	if renewalChannel != nil {
		view.RenewalProvider = map[string]string{"id": renewalProviderID}
	}
	view.Active, err = s.repo.MembershipBenefits(actor.ID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	view.Subscriptions, err = s.repo.MembershipSubscriptions(actor.ID)
	if err != nil {
		return nil, err
	}
	view.Lots, err = s.repo.MembershipLots(actor.ID)
	if err != nil {
		return nil, err
	}
	return view, nil
}

func (s *Service) AdminMembershipPlans(actor *model.User) ([]MembershipPlanView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	return s.membershipPlans(true)
}

func (s *Service) PublicMembershipPlans() ([]MembershipPlanView, error) {
	return s.membershipPlans(false)
}

func (s *Service) membershipPlans(all bool) ([]MembershipPlanView, error) {
	views := []MembershipPlanView{}
	showCreators := all
	if !all {
		var err error
		showCreators, err = s.FeatureEnabled(FeatureCredits)
		if err != nil {
			return nil, err
		}
	}
	if showCreators {
		plans, err := s.repo.MembershipPlans(all)
		if err != nil {
			return nil, err
		}
		for _, plan := range plans {
			views = append(views, membershipPlanView(plan))
		}
	}
	if !all {
		available, err := s.FeatureEnabled(FeatureCustomChannels)
		if err != nil {
			return nil, err
		}
		if available {
			p, err := s.repo.TopupProduct(model.StudioPassProductID)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return nil, err
			}
			if err == nil && p.Enabled && p.Kind == model.TopupProductKindStudioPass {
				views = append(views, MembershipPlanView{MembershipPlan: model.MembershipPlan{ID: p.ID, Name: "创作主场", Enabled: true, QuarterlyAmountFen: p.AmountFen}, Family: "home", Currency: p.Currency, QuarterlyProductID: p.ID})
			}
		} else if !showCreators {
			return nil, s.RequireFeature(FeatureCredits)
		}
	}
	return views, nil
}

func validateMembershipPlan(req MembershipPlanRequest) error {
	if strings.TrimSpace(req.Name) == "" || len([]rune(req.Name)) > 80 || len([]rune(req.Description)) > 500 {
		return BadAuthRequest("请填写80字以内的套餐名和500字以内的介绍")
	}
	if req.Version < 0 || req.MonthlyAmountFen < 0 || req.MonthlyAmountFen > 100_000_000 || req.QuarterlyAmountFen < 0 || req.QuarterlyAmountFen > 100_000_000 || req.AnnualAmountFen < 0 || req.AnnualAmountFen > 100_000_000 {
		return BadAuthRequest("套餐价格或版本无效")
	}
	if req.Enabled && req.MonthlyAmountFen == 0 {
		return BadAuthRequest("上架套餐必须设置月付价格")
	}
	if req.MonthlyCreditsMicrocredits <= 0 || req.MonthlyCreditsMicrocredits > maxTopupCreditsMicrocredits {
		return BadAuthRequest("请设置有效的每月积分")
	}
	if req.ConcurrentTasks < 1 || req.ConcurrentTasks > 100 || req.StorageBytes < 0 || req.StorageBytes > maxStorageGrantBytes || req.CreditGraceDays < 0 || req.CreditGraceDays > 31 {
		return BadAuthRequest("任务额度、容量或积分宽限期无效")
	}
	// Keep the effective credit price within the existing maximum 25% top-up bonus.
	// Model prices are not discounted again. This also checks annual gifts over all 12 cycles.
	if !req.CreditsAtPurchase && req.Enabled && (req.MonthlyCreditsMicrocredits > req.MonthlyAmountFen*CreditScale*125/100 || (req.QuarterlyAmountFen > 0 && req.MonthlyCreditsMicrocredits*3 > req.QuarterlyAmountFen*CreditScale*125/100) || (req.AnnualAmountFen > 0 && req.MonthlyCreditsMicrocredits*12 > req.AnnualAmountFen*CreditScale*125/100)) {
		return BadAuthRequest("套餐赠分超过25%上限，请调整价格或积分，避免叠加优惠侵蚀模型利润")
	}
	return nil
}

func (s *Service) SaveMembershipPlan(actor *model.User, id string, req MembershipPlanRequest) (*MembershipPlanView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if req.CreditsAtPurchase && req.MonthlyAmountFen >= 0 && req.MonthlyAmountFen <= 100_000_000 {
		req.MonthlyCreditsMicrocredits = req.MonthlyAmountFen * model.MicrocreditsPerCNYFen
	}
	if err := validateMembershipPlan(req); err != nil {
		return nil, err
	}
	id = strings.TrimSpace(id)
	if id == "" {
		if req.Version != 0 {
			return nil, BadAuthRequest("新套餐版本必须为0")
		}
		id = newID()
	}
	plan := model.MembershipPlan{ID: id, Name: strings.TrimSpace(req.Name), Description: strings.TrimSpace(req.Description), Enabled: req.Enabled, SortOrder: req.SortOrder, MonthlyAmountFen: req.MonthlyAmountFen, AnnualAmountFen: req.AnnualAmountFen, MonthlyCreditsMicrocredits: req.MonthlyCreditsMicrocredits, ConcurrentTasks: req.ConcurrentTasks, StorageBytes: req.StorageBytes, CreditGraceDays: req.CreditGraceDays}
	plan.QuarterlyAmountFen, plan.CreditsAtPurchase = req.QuarterlyAmountFen, req.CreditsAtPurchase
	if err := s.repo.SaveMembershipPlan(&plan, req.Version, actor.ID); err != nil {
		if errors.Is(err, repository.ErrMembershipVersion) {
			return nil, NewAppError(http.StatusConflict, err.Error())
		}
		return nil, err
	}
	view := membershipPlanView(plan)
	return &view, nil
}

func (s *Service) RunMembershipWorker(ctx context.Context) {
	timer := time.NewTicker(time.Minute)
	defer timer.Stop()
	for {
		after := ""
		for {
			users, err := s.repo.DueMembershipUsers(time.Now().UTC(), after, 500)
			if err != nil {
				slog.Error("membership scan failed", "error", err)
				break
			} else {
				for _, id := range users {
					if ctx.Err() != nil {
						return
					}
					if err := s.repo.SyncMembership(id, time.Now().UTC()); err != nil {
						slog.Error("membership synchronization failed", "userId", id, "error", err)
					}
				}
			}
			if len(users) < 500 {
				break
			}
			after = users[len(users)-1]
		}
		s.syncDueMembershipRenewals(ctx)
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}

var membershipCards = map[string]struct {
	name string
	days int
}{
	"week": {"周卡", 7}, "month": {"月卡", 30}, "quarter": {"季卡", 90}, "year": {"年卡", 365},
}

type MembershipStatus struct {
	SalesEnabled bool                     `json:"salesEnabled"`
	BaseGroup    string                   `json:"baseGroup"`
	Periods      []model.MembershipPeriod `json:"periods"`
}

func (s *Service) membershipSalesEnabled() (bool, error) {
	row, err := s.repo.SystemSettingOptional(model.MembershipSalesKey)
	if err != nil || row == nil {
		return false, err
	}
	return strconv.ParseBool(row.ValueJSON)
}

func (s *Service) SetMembershipSales(actor *model.User, enabled bool) error {
	if err := s.RequireAdmin(actor); err != nil {
		return err
	}
	if err := s.repo.SaveSystemSetting(&model.SystemSetting{Key: model.MembershipSalesKey, ValueJSON: strconv.FormatBool(enabled), UpdatedBy: actor.ID}); err != nil {
		return err
	}
	return s.appendAdminAudit(actor, "membership.sales", "membership", "sales", "修改会员销售开关", map[string]bool{"enabled": enabled})
}

func (s *Service) SaveMembershipCard(actor *model.User, term string, in model.MembershipCardInput) error {
	if err := s.RequireAdmin(actor); err != nil {
		return err
	}
	card, ok := membershipCards[term]
	if !ok {
		return BadAuthRequest("不支持的会员卡周期")
	}
	group := strings.TrimSpace(in.MembershipGroup)
	if group == "" || strings.TrimSpace(in.Currency) == "" || in.AmountFen <= 0 || in.AmountFen > 100_000_000 || in.CreditsMicrocredits < 0 || in.CreditsMicrocredits > maxTopupCreditsMicrocredits {
		return BadAuthRequest("请设置有效的售价、币种、用户组和赠送积分")
	}
	currency, err := normalizePaymentCurrency(in.Currency)
	if err != nil {
		return err
	}
	p := model.TopupProduct{ID: "membership-" + term, Kind: model.TopupProductKindMembership, Name: card.name, MembershipTerms: model.MembershipTerms{MembershipDays: card.days, MembershipGroup: group},
		Enabled: in.Enabled, AmountFen: in.AmountFen, Currency: currency, CreditsMicrocredits: in.CreditsMicrocredits, SaleStrategy: model.TopupSaleStrategyUnlimited, SortOrder: card.days, CreatedBy: actor.ID, UpdatedBy: actor.ID}
	if err := s.repo.SaveMembershipCard(&p); err != nil {
		if errors.Is(err, repository.ErrMembershipGroupMissing) {
			return BadAuthRequest("绑定的用户组不存在")
		}
		return err
	}
	return s.appendAdminAudit(actor, "membership.card", "topup_product", p.ID, "修改会员卡", in)
}

func (s *Service) MembershipStatus(user *model.User) (*MembershipStatus, error) {
	if user == nil {
		return nil, Unauthorized("请先登录")
	}
	enabled, err := s.membershipSalesEnabled()
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.MembershipPeriods(user.ID, time.Now())
	if err != nil {
		return nil, err
	}
	return &MembershipStatus{SalesEnabled: enabled, BaseGroup: normalizeUserGroupCode(user.UserGroup), Periods: rows}, nil
}

func (s *Service) effectiveMembershipGroup(user *model.User, now time.Time) (*resolvedUserGroup, *time.Time, error) {
	code := user.UserGroup
	var end *time.Time
	if user.MembershipUntil != nil && now.Before(*user.MembershipUntil) {
		period, err := s.repo.ActiveMembershipPeriod(user.ID, now)
		if err != nil {
			return nil, nil, err
		}
		code, end = period.MembershipGroup, period.MembershipEndsAt
	}
	group, err := s.resolvedUserGroup(code)
	return group, end, err
}
