package model

const (
	CustomCreditPackID       = "yingxue-custom-credits"
	MinCustomCredits   int64 = 100
	MaxCustomCredits   int64 = 100_000_000
)

// Custom credits are sold in whole points, at one CNY fen per point.
func CustomCreditPack(credits int64) (TopupProduct, bool) {
	if credits < MinCustomCredits || credits > MaxCustomCredits {
		return TopupProduct{}, false
	}
	return TopupProduct{
		ID: CustomCreditPackID, Name: "自选积分", Kind: TopupProductKindCredits, Enabled: true,
		Currency: "CNY", AmountFen: credits, CreditsMicrocredits: credits * MicrocreditsPerCNYFen,
		SaleStrategy: TopupSaleStrategyUnlimited,
	}, true
}
