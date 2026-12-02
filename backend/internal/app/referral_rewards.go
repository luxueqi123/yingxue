package app

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func validateReferralRewards(s ReferralSetting) error {
	p := s.Rewards
	if p == nil {
		return nil
	}
	for _, v := range []int64{p.RegistrationCredits, p.WelcomeCredits, p.FirstOrderCapCredits} {
		if v < 0 || v > 1_000_000 {
			return BadAuthRequest("单项奖励积分须为 0 到 100 万")
		}
	}
	if p.HoldDays < 0 || p.HoldDays > 365 || p.FirstOrderRateBasisPoints < 0 || p.FirstOrderRateBasisPoints > 5000 || ((p.FirstOrderRateBasisPoints == 0) != (p.FirstOrderCapCredits == 0)) {
		return BadAuthRequest("请核对冻结期、首单奖励比例和上限")
	}
	lastCount, lastRate := int64(0), s.CommissionRateBasisPoints
	for _, tier := range p.Tiers {
		if tier.PaidFriends <= lastCount || tier.PaidFriends > 1_000_000 || tier.RateBasisPoints <= lastRate || tier.RateBasisPoints > 5000 {
			return BadAuthRequest("阶梯人数与返佣比例须逐级递增，最高返佣 50%")
		}
		lastCount, lastRate = tier.PaidFriends, tier.RateBasisPoints
	}
	if p.RegistrationCredits == 0 && p.WelcomeCredits == 0 && p.FirstOrderRateBasisPoints == 0 && len(p.Tiers) == 0 {
		return BadAuthRequest("请设置至少一项活动奖励")
	}
	return nil
}
func issueRegistrationRewards(tx *repository.Repository, b *model.ReferralBinding, p *model.ReferralRewardPolicy) error {
	if b.CreatedAt.Before(p.EffectiveAt) {
		return nil
	}
	if err := tx.IssueReferralReward(b.InviterUserID, "registration", b.InviteeUserID, "", p.RegistrationCredits*CreditScale, p.HoldDays, b.CreatedAt); err != nil {
		return err
	}
	return tx.IssueReferralReward(b.InviteeUserID, "welcome", b.InviteeUserID, "", p.WelcomeCredits*CreditScale, p.HoldDays, b.CreatedAt)
}
func issuePaymentReferralRewards(tx *repository.Repository, b *model.ReferralBinding, order *model.PaymentOrder, s ReferralSetting) error {
	p := s.Rewards
	if p.FirstOrderRateBasisPoints == 0 && len(p.Tiers) == 0 {
		return nil
	}
	paid, first, err := tx.ReferralPaidMilestone(b, order)
	if err != nil {
		return err
	}
	if first {
		award := min(referralCommissionAmount(order.CreditsMicrocredits, p.FirstOrderRateBasisPoints), p.FirstOrderCapCredits*CreditScale)
		if err = tx.IssueReferralReward(b.InviteeUserID, "first_order", b.InviteeUserID, order.ID, award, p.HoldDays, *order.CreditedAt); err != nil {
			return err
		}
	}
	rate := s.CommissionRateBasisPoints
	for _, tier := range p.Tiers {
		if paid >= tier.PaidFriends {
			rate = tier.RateBasisPoints
		}
	}
	extra := referralCommissionAmount(order.CreditsMicrocredits, rate) - referralCommissionAmount(order.CreditsMicrocredits, s.CommissionRateBasisPoints)
	return tx.IssueReferralReward(b.InviterUserID, "tier", order.ID, order.ID, extra, p.HoldDays, *order.CreditedAt)
}

type ReferralRewardPage struct {
	Rewards []model.ReferralReward `json:"rewards"`
	Total   int64                  `json:"total"`
}

func (s *Service) ReferralActivityRewards(actor *model.User, admin bool, page, limit int) (*ReferralRewardPage, error) {
	if actor == nil {
		return nil, NewAppError(http.StatusUnauthorized, "请先登录")
	}
	owner := actor.ID
	if admin {
		if err := s.RequireAdmin(actor); err != nil {
			return nil, err
		}
		owner = ""
	}
	page, limit = normalizeAdminPage(page, limit)
	rows, n, err := s.repo.ReferralRewardPage(owner, page, limit)
	if err != nil {
		return nil, err
	}
	return &ReferralRewardPage{Rewards: rows, Total: n}, nil
}
func (s *Service) RevokeReferralReward(actor *model.User, id, reason string) error {
	if err := s.RequireAdmin(actor); err != nil {
		return err
	}
	reason = strings.TrimSpace(reason)
	if reason == "" || utf8.RuneCountInString(reason) > 240 {
		return BadAuthRequest("请填写 1 到 240 字的撤销原因")
	}
	err := s.repo.RevokeReferralReward(id, actor.ID, reason, time.Now().UTC())
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return NotFound("活动奖励不存在")
	}
	return err
}
