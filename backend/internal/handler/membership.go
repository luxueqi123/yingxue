package handler

import (
	"errors"
	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/service"
	"net/http"
	"strconv"
)

func publicMembershipCatalog(svc *service.Service) (gin.H, error) {
	plans, err := svc.PublicMembershipPlans()
	if err != nil {
		return nil, err
	}
	rate, err := svc.PublicDisplayUSDCNYRate()
	if err != nil {
		return nil, err
	}
	return gin.H{"plans": plans, "usdCnyRate": rate}, nil
}

func registerMembershipRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.POST("/membership/home/trial", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		home, err := svc.StartStudioTrial(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"home": home})
	})
	r.GET("/membership/home/projects/:id", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		binding, err := svc.StudioBinding(user, c.Param("id"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"binding": binding})
	})
	setBinding := func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var binding *service.StudioBindingRequest
		if c.Request.Method == http.MethodPut {
			binding = &service.StudioBindingRequest{}
			if err := c.ShouldBindJSON(binding); err != nil {
				fail(c, http.StatusBadRequest, err)
				return
			}
		}
		link, err := svc.SaveStudioBinding(user, c.Param("id"), binding)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"binding": link})
	}
	r.PUT("/membership/home/projects/:id", setBinding)
	r.DELETE("/membership/home/projects/:id", setBinding)
	r.GET("/public/credit-packs", func(c *gin.Context) {
		packs, err := svc.PublicCreditPacks()
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"products": packs, "custom": gin.H{
			"productId": model.CustomCreditPackID, "minCredits": model.MinCustomCredits, "maxCredits": model.MaxCustomCredits,
			"stepCredits": 1, "amountFenPerCredit": 1, "currency": "CNY",
		}})
	})
	r.GET("/public/credit-packs/quote", func(c *gin.Context) {
		credits, err := strconv.ParseInt(c.Query("credits"), 10, 64)
		if err != nil {
			fail(c, http.StatusBadRequest, errors.New("请输入整数积分数量"))
			return
		}
		quote, err := svc.QuoteCustomCredits(credits)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, quote)
	})
	r.POST("/membership/renewals/quote", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req struct {
			ProductID string `json:"productId"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		q, err := svc.MembershipRenewalQuote(user, req.ProductID)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, q)
	})
	r.POST("/membership/renewals", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req service.RenewalRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		row, err := svc.StartMembershipRenewal(c.Request.Context(), user, req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"renewal": row})
	})
	renewal := func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		row, err := svc.RefreshMembershipRenewal(c.Request.Context(), user, c.Param("id"), c.Request.Method == http.MethodDelete)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"renewal": row})
	}
	r.GET("/membership/renewals/:id", renewal)
	r.DELETE("/membership/renewals/:id", renewal)
	r.GET("/public/membership-plans", func(c *gin.Context) {
		catalog, err := publicMembershipCatalog(svc)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, catalog)
	})
	r.GET("/membership", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		view, err := svc.Membership(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, view)
	})
	r.GET("/admin/membership/plans", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		plans, err := svc.AdminMembershipPlans(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"plans": plans})
	})
	save := func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req service.MembershipPlanRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		plan, err := svc.SaveMembershipPlan(user, c.Param("id"), req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"plan": plan})
	}
	r.POST("/admin/membership/plans", save)
	r.PATCH("/admin/membership/plans/:id", save)
}

func registerMembershipCardRoutes(api, admin *gin.RouterGroup, svc *service.Service) {
	api.GET("/payments/membership", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		state, err := svc.MembershipStatus(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, state)
	})
	admin.PUT("/membership/sales", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var in struct {
			Enabled *bool `json:"enabled" binding:"required"`
		}
		if err := c.ShouldBindJSON(&in); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		if err := svc.SetMembershipSales(user, *in.Enabled); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"enabled": *in.Enabled})
	})
	admin.PUT("/membership/cards/:term", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var in struct {
			Enabled   *bool  `json:"enabled" binding:"required"`
			Credits   *int64 `json:"creditsMicrocredits" binding:"required"`
			Currency  string `json:"currency" binding:"required"`
			AmountFen int64  `json:"amountFen" binding:"required"`
			Group     string `json:"membershipGroup" binding:"required"`
		}
		if err := c.ShouldBindJSON(&in); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		card := model.MembershipCardInput{Enabled: *in.Enabled, CreditsMicrocredits: *in.Credits, Currency: in.Currency, AmountFen: in.AmountFen, MembershipGroup: in.Group}
		if err := svc.SaveMembershipCard(user, c.Param("term"), card); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"ok": true})
	})
}
