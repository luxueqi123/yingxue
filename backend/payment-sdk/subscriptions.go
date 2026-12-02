package paymentsdk

import (
	"context"
	"net/http"
	"time"
)

type CreateSubscriptionRequest struct {
	AgreementID string     `json:"agreementId"`
	PlanKey     string     `json:"planKey"`
	Name        string     `json:"name"`
	AmountMinor int64      `json:"amountMinor"`
	Currency    string     `json:"currency"`
	Months      int        `json:"months"`
	StartTime   *time.Time `json:"startTime,omitempty"`
	ReturnURL   string     `json:"returnUrl"`
	CancelURL   string     `json:"cancelUrl"`
}

type SubscriptionRequest struct {
	AgreementID    string `json:"agreementId"`
	SubscriptionID string `json:"subscriptionId"`
}
type SubscriptionResult struct {
	AgreementID    string     `json:"agreementId"`
	SubscriptionID string     `json:"subscriptionId"`
	PlanID         string     `json:"planId"`
	Status         string     `json:"status"`
	ApprovalURL    string     `json:"approvalUrl,omitempty"`
	NextBillingAt  *time.Time `json:"nextBillingAt,omitempty"`
}
type SubscriptionNotification struct {
	EventID        string    `json:"eventId"`
	EventType      string    `json:"eventType"`
	SubscriptionID string    `json:"subscriptionId,omitempty"`
	TransactionID  string    `json:"transactionId,omitempty"`
	PaidAt         time.Time `json:"paidAt,omitempty"`
	Ignored        bool      `json:"ignored,omitempty"`
}
type SubscriptionTransactionsRequest struct {
	SubscriptionID string    `json:"subscriptionId"`
	AgreementID    string    `json:"agreementId"`
	StartTime      time.Time `json:"startTime"`
	EndTime        time.Time `json:"endTime"`
}
type SubscriptionTransaction struct {
	TransactionID string    `json:"transactionId"`
	Status        string    `json:"status"`
	Currency      string    `json:"currency"`
	AmountMinor   int64     `json:"amountMinor"`
	PaidAt        time.Time `json:"paidAt"`
}
type SubscriptionTransactionsResult struct {
	Transactions []SubscriptionTransaction `json:"transactions"`
}
type SubscriptionProvider interface {
	CreateSubscription(context.Context, Config, CreateSubscriptionRequest) (SubscriptionResult, error)
	QuerySubscription(context.Context, Config, SubscriptionRequest) (SubscriptionResult, error)
	CancelSubscription(context.Context, Config, SubscriptionRequest) error
	VerifySubscriptionNotification(context.Context, Config, http.Header, []byte) (SubscriptionNotification, error)
	SubscriptionTransactions(context.Context, Config, SubscriptionTransactionsRequest) (SubscriptionTransactionsResult, error)
}
