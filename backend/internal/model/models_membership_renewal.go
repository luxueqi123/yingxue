package model

import "time"

// MembershipRenewal is a buyer-authorized external subscription. Each confirmed
// charge is stored as a normal payment order and grants the corresponding term.
type MembershipRenewal struct {
	ID                    string     `json:"id" gorm:"primaryKey;size:36"`
	UserID                string     `json:"-" gorm:"size:36;index;uniqueIndex:idx_member_renew_key,priority:1"`
	IdempotencyKey        string     `json:"-" gorm:"size:120;uniqueIndex:idx_member_renew_key,priority:2"`
	ActiveUser            *string    `json:"-" gorm:"size:36;uniqueIndex"`
	ProductID             string     `json:"productId" gorm:"size:36"`
	PlanName              string     `json:"planName" gorm:"size:120"`
	Months                int        `json:"months"`
	PlanSnapshot          string     `json:"-" gorm:"type:text"`
	CreditsMicrocredits   int64      `json:"-"`
	AmountFen             int64      `json:"amountFen"`
	Currency              string     `json:"currency" gorm:"size:8"`
	SettlementAmountMinor int64      `json:"settlementAmountMinor"`
	SettlementCurrency    string     `json:"settlementCurrency" gorm:"size:8"`
	ExchangeRateMicros    int64      `json:"-"`
	ConfigID              string     `json:"-" gorm:"size:36"`
	ConfigVersion         int64      `json:"-"`
	PluginVersion         string     `json:"-" gorm:"size:40"`
	SubscriptionID        *string    `json:"-" gorm:"size:128;uniqueIndex"`
	ProviderPlanID        string     `json:"-" gorm:"size:128"`
	Status                string     `json:"status" gorm:"size:32;index"`
	ApprovalURL           string     `json:"approvalUrl,omitempty" gorm:"type:text"`
	StartsAt              *time.Time `json:"startsAt,omitempty"`
	NextBillingAt         *time.Time `json:"nextBillingAt,omitempty"`
	LastCheckedAt         *time.Time `json:"-"`
	SyncAfter             time.Time  `json:"-" gorm:"index"`
	CreatedAt             time.Time  `json:"createdAt"`
	UpdatedAt             time.Time  `json:"updatedAt"`
}

type MembershipRenewalReversal struct {
	TransactionID string `gorm:"primaryKey;size:96"`
	RenewalID     string `gorm:"size:36;index"`
	EventID       string `gorm:"size:128;uniqueIndex"`
	Status        string `gorm:"size:24"`
	CreatedAt     time.Time
}
