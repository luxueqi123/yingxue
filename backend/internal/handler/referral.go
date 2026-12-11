package handler

import (
	"encoding/json"
	"net/http"

	"infinite-canvas/backend/internal/service"

	"github.com/gin-gonic/gin"
)

// RegisterReferralRoutes 注册推广中心接口；开放资格和管理员权限都在 service 校验。
func RegisterReferralRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.GET("/public/referral", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		setting, err := svc.PublicReferralSetting()
		if err != nil {
			failService(c, err)
			return
		}
		available := setting.Enabled && setting.Mode == service.ReferralModeAll
		ok(c, gin.H{
			"available":                 available,
			"enabled":                   setting.Enabled,
			"mode":                      setting.Mode,
			"commissionRateBasisPoints": setting.CommissionRateBasisPoints,
			"rewards":                   setting.Rewards,
		})
	})
	for _, route := range []struct {
		path  string
		admin bool
	}{{"/referral/rewards", false}, {"/admin/referral/rewards", true}} {
		r.GET(route.path, func(c *gin.Context) {
			user, err := currentUser(c, svc)
			if err != nil {
				failService(c, err)
				return
			}
			page, limit, err := parsePaginationQuery(c, 20)
			if err != nil {
				fail(c, http.StatusBadRequest, err)
				return
			}
			result, err := svc.ReferralActivityRewards(user, route.admin, page, limit)
			if err != nil {
				failService(c, err)
				return
			}
			ok(c, result)
		})
	}
	r.POST("/admin/referral/rewards/:id/revoke", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req struct {
			Reason string `json:"reason"`
		}
		if err = c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		if err = svc.RevokeReferralReward(user, c.Param("id"), req.Reason); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{})
	})
	r.GET("/referral", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		overview, err := svc.ReferralOverview(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, overview)
	})
	r.GET("/referral/invitees", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		page, limit, err := parsePaginationQuery(c, 20)
		if err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		result, err := svc.ReferralInvitees(user, page, limit)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	r.GET("/referral/commissions", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		page, limit, err := parsePaginationQuery(c, 20)
		if err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		result, err := svc.ReferralCommissions(user, page, limit)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	r.GET("/admin/settings/referral", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		setting, err := svc.AdminReferralSetting(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"setting": setting})
	})
	r.PATCH("/admin/settings/referral", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var body struct {
			Enabled                   bool            `json:"enabled"`
			Mode                      string          `json:"mode"`
			CommissionRateBasisPoints int64           `json:"commissionRateBasisPoints"`
			Rewards                   json.RawMessage `json:"rewards"`
		}
		if err := c.ShouldBindJSON(&body); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		req := service.ReferralSetting{Enabled: body.Enabled, Mode: body.Mode, CommissionRateBasisPoints: body.CommissionRateBasisPoints}
		if body.Rewards == nil {
			current, err := svc.AdminReferralSetting(user)
			if err != nil {
				failService(c, err)
				return
			}
			req.Rewards = current.Rewards
		} else if err := json.Unmarshal(body.Rewards, &req.Rewards); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		setting, err := svc.UpdateReferralSetting(user, req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"setting": setting})
	})
	r.GET("/admin/referral/commissions", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		page, limit, err := parsePaginationQuery(c, 20)
		if err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		result, err := svc.AdminReferralCommissions(user, page, limit)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
}
