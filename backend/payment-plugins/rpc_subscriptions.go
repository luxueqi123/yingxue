package paymentplugins

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	sdk "infinite-canvas/backend/payment-sdk"
	"net/http"
)

func runSubscriptionRPC(ctx context.Context, provider sdk.SubscriptionProvider, r rpcRequest) (any, error) {
	switch r.Operation {
	case "create_subscription":
		var input sdk.CreateSubscriptionRequest
		if err := json.Unmarshal(r.Request, &input); err != nil {
			return nil, err
		}
		return provider.CreateSubscription(ctx, r.Config, input)
	case "query_subscription", "cancel_subscription":
		var input sdk.SubscriptionRequest
		if err := json.Unmarshal(r.Request, &input); err != nil {
			return nil, err
		}
		if r.Operation == "cancel_subscription" {
			return nil, provider.CancelSubscription(ctx, r.Config, input)
		}
		return provider.QuerySubscription(ctx, r.Config, input)
	case "subscription_transactions":
		var input sdk.SubscriptionTransactionsRequest
		if err := json.Unmarshal(r.Request, &input); err != nil {
			return nil, err
		}
		return provider.SubscriptionTransactions(ctx, r.Config, input)
	case "verify_subscription_notification":
		body, err := base64.StdEncoding.DecodeString(r.Body)
		if err != nil {
			return nil, err
		}
		return provider.VerifySubscriptionNotification(ctx, r.Config, http.Header(r.Headers), body)
	}
	return nil, errors.New("不支持的订阅操作")
}
