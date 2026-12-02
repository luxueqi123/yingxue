package payment

import (
	"context"
	"encoding/base64"
	"net/http"

	sdk "infinite-canvas/backend/payment-sdk"
)

func (p *RPCProvider) CreateSubscription(ctx context.Context, config Config, request sdk.CreateSubscriptionRequest) (sdk.SubscriptionResult, error) {
	var result sdk.SubscriptionResult
	err := p.call(ctx, rpcRequest{Version: pluginRPCVersion, Operation: "create_subscription", Config: config, Request: request}, &result)
	return result, err
}

func (p *RPCProvider) QuerySubscription(ctx context.Context, config Config, request sdk.SubscriptionRequest) (sdk.SubscriptionResult, error) {
	var result sdk.SubscriptionResult
	err := p.call(ctx, rpcRequest{Version: pluginRPCVersion, Operation: "query_subscription", Config: config, Request: request}, &result)
	return result, err
}

func (p *RPCProvider) CancelSubscription(ctx context.Context, config Config, request sdk.SubscriptionRequest) error {
	return p.call(ctx, rpcRequest{Version: pluginRPCVersion, Operation: "cancel_subscription", Config: config, Request: request}, nil)
}

func (p *RPCProvider) VerifySubscriptionNotification(ctx context.Context, config Config, headers http.Header, body []byte) (sdk.SubscriptionNotification, error) {
	var result sdk.SubscriptionNotification
	err := p.call(ctx, rpcRequest{Version: pluginRPCVersion, Operation: "verify_subscription_notification", Config: config, Headers: headers, Body: base64.StdEncoding.EncodeToString(body)}, &result)
	return result, err
}

func (p *RPCProvider) SubscriptionTransactions(ctx context.Context, config Config, request sdk.SubscriptionTransactionsRequest) (sdk.SubscriptionTransactionsResult, error) {
	var result sdk.SubscriptionTransactionsResult
	err := p.call(ctx, rpcRequest{Version: pluginRPCVersion, Operation: "subscription_transactions", Config: config, Request: request}, &result)
	return result, err
}
