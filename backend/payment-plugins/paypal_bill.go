package paymentplugins

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type paypalReportPage struct {
	Page      int       `json:"page"`
	Pages     int       `json:"total_pages"`
	Total     *int      `json:"total_items"`
	Refreshed time.Time `json:"last_refreshed_datetime"`
	Details   []struct {
		Transaction struct {
			ID      string      `json:"transaction_id"`
			Event   string      `json:"transaction_event_code"`
			Status  string      `json:"transaction_status"`
			Custom  string      `json:"custom_field"`
			Invoice string      `json:"invoice_id"`
			Started time.Time   `json:"transaction_initiation_date"`
			Amount  paypalMoney `json:"transaction_amount"`
		} `json:"transaction_info"`
	} `json:"transaction_details"`
}

func (p *PayPalProvider) DownloadTradeBill(ctx context.Context, c Config, date time.Time) ([]BillRecord, error) {
	// RPC transports a calendar date, while the host compares that date in its Shanghai billing timezone.
	start := time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.FixedZone("Asia/Shanghai", 8*60*60))
	end := start.AddDate(0, 0, 1)
	now := p.now()
	if now.Before(end.Add(3*time.Hour)) || start.Before(now.AddDate(-3, 0, 0)) {
		return nil, errors.New("PayPal 交易报告仅能核对最近三年且已结束三小时以上的账期")
	}
	token, err := p.token(ctx, c)
	if err != nil {
		return nil, err
	}
	params := url.Values{"start_date": {start.UTC().Format(time.RFC3339)}, "end_date": {end.Add(-time.Second).UTC().Format(time.RFC3339)},
		"fields": {"transaction_info"}, "transaction_status": {"S"}, "transaction_currency": {"USD"},
		"balance_affecting_records_only": {"Y"}, "page_size": {"100"}}
	records := []BillRecord{}
	seen := make(map[string]bool)
	read, total := 0, -1
	for page := 1; ; page++ {
		params.Set("page", strconv.Itoa(page))
		var response paypalReportPage
		if err := p.api(ctx, token, http.MethodGet, "/v1/reporting/transactions?"+params.Encode(), "", nil, &response); err != nil {
			return nil, err
		}
		if response.Total == nil || *response.Total < 0 || *response.Total > maxTradeBillRecords ||
			(response.Page != page && !(page == 1 && *response.Total == 0 && response.Page == 0)) ||
			(total >= 0 && total != *response.Total) || (response.Pages != (*response.Total+99)/100 && !(response.Pages == 1 && *response.Total == 0)) {
			return nil, errors.New("PayPal 交易报告分页不完整")
		}
		if !response.Refreshed.IsZero() && response.Refreshed.Before(end.Add(-time.Second)) {
			return nil, errors.New("PayPal 交易报告未更新至账期结束")
		}
		total = *response.Total
		read += len(response.Details)
		for _, detail := range response.Details {
			t := detail.Transaction
			if !strings.HasPrefix(t.Custom, paypalTag(c)) || !strings.HasPrefix(t.Event, "T00") {
				continue
			}
			fen, err := parseYuanToFen(t.Amount.Value)
			if err != nil || fen <= 0 || t.Amount.Currency != "USD" || t.Status != "S" || t.Invoice == "" ||
				t.Custom != paypalTag(c)+t.Invoice || !paypalID.MatchString(t.ID) || seen[t.ID] || t.Started.Before(start) || !t.Started.Before(end) {
				return nil, errors.New("PayPal 交易明细的标识、金额或日期不一致")
			}
			seen[t.ID] = true
			records = append(records, BillRecord{MerchantOrderNo: t.Invoice, ProviderTradeNo: t.ID, ProviderStatus: "CAPTURE_COMPLETED", AmountFen: fen, Currency: "USD", PaidAt: t.Started})
		}
		if page >= response.Pages {
			if total != read {
				return nil, errors.New("PayPal 交易报告明细数量不完整")
			}
			return records, nil
		}
		if len(response.Details) != 100 {
			return nil, errors.New("PayPal 交易报告缺页")
		}
	}
}
