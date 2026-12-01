package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
)

// Charging an approved checkout and cancelling it use the same order lease
// across workers and serving slots. Reread the order after acquiring it.
func (s *Service) lockHostedPayment(ctx context.Context, id string) (*model.PaymentOrder, func(), error) {
	if s.runtimeErr != nil {
		return nil, nil, s.runtimeErr
	}
	wait, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	// Three sequential provider RPCs at most (query, close, recheck), each
	// bounded to 30 seconds by the RPC runner.
	release, err := s.coordinator.AcquireWithWait(wait, "payment-hosted:"+id, 1, 3*time.Minute)
	if err != nil {
		return nil, nil, err
	}
	order, err := s.repo.PaymentOrder(id)
	if err != nil {
		release()
		return nil, nil, err
	}
	return order, release, nil
}

// PayPal registers one address per webhook. These unsigned hints ONLY choose
// the configuration for verification, including when that version was rotated.
func (s *Service) paypalNotificationConfig(raw []byte) (*model.PaymentProviderConfig, error) {
	var event struct {
		Type     string `json:"event_type"`
		Resource struct {
			ID      string `json:"id"`
			Invoice string `json:"invoice_id"`
			Units   []struct {
				Invoice string `json:"invoice_id"`
			} `json:"purchase_units"`
			Supplementary struct {
				Related struct {
					OrderID string `json:"order_id"`
				} `json:"related_ids"`
			} `json:"supplementary_data"`
		} `json:"resource"`
	}
	if err := json.Unmarshal(raw, &event); err != nil {
		return nil, err
	}
	orderID := event.Resource.Supplementary.Related.OrderID
	invoice := event.Resource.Invoice
	if strings.HasPrefix(event.Type, "CHECKOUT.ORDER.") {
		orderID = event.Resource.ID
		if len(event.Resource.Units) == 1 {
			invoice = event.Resource.Units[0].Invoice
		}
	}
	const provider = "paypal-checkout"
	var order *model.PaymentOrder
	err := gorm.ErrRecordNotFound
	if orderID != "" {
		order, err = s.repo.PaymentOrderByProviderOrderID(provider, orderID)
	}
	if errors.Is(err, gorm.ErrRecordNotFound) && invoice != "" {
		order, err = s.repo.PaymentOrderByMerchant(provider, invoice)
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return s.repo.LatestPaymentProviderConfig(provider)
	}
	if err != nil {
		return nil, err
	}
	return s.repo.PaymentProviderConfig(order.ProviderConfigID)
}
