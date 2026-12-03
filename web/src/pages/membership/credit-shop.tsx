import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Spin } from "antd";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { formatCredits } from "@/constant/credits";
import { formatPaymentAmount, getCustomCreditQuote, listPublicCreditPacks, listTopupProducts, type CreditPack } from "@/services/api/payments";
import { useUserStore } from "@/stores/use-user-store";
import { displayPrice, type DisplayCurrency } from "./pricing-offers";
import PricingReference from "./pricing-reference";

export default function CreditShop({ displayCurrency, exchangeRate }: { displayCurrency?: DisplayCurrency; exchangeRate?: string }) {
    const { t, i18n } = useTranslation();
    const userId = useUserStore((state) => state.user?.id);
    const client = useQueryClient();
    const location = useLocation();
    const navigate = useNavigate();
    const catalog = useQuery({ queryKey: ["public-credit-packs"], queryFn: ({ signal }) => listPublicCreditPacks(signal), staleTime: 15_000 });
    const account = useQuery({ queryKey: ["credit-shop-products", userId], queryFn: ({ signal }) => listTopupProducts(signal), enabled: Boolean(userId) });
    const products = account.data?.products.filter((p) => p.kind === "credits") ?? catalog.data?.products ?? [];
    const [selection, setSelection] = useState("");
    const [customQuantity, setCustomQuantity] = useState<number | null>(null);
    const checkout = useRef<HTMLDivElement>(null);
    const custom = catalog.data?.custom;
    const customActive = Boolean(custom && selection === custom.productId);
    const validQuantity =
        custom && customQuantity !== null && Number.isSafeInteger(customQuantity) && customQuantity >= custom.minCredits && customQuantity <= custom.maxCredits && (customQuantity - custom.minCredits) % custom.stepCredits === 0 ? customQuantity : null;
    const customQuote = useQuery({ queryKey: ["custom-credit-quote", validQuantity], queryFn: ({ signal }) => getCustomCreditQuote(validQuantity!, signal), enabled: customActive && validQuantity !== null, staleTime: 15_000, retry: false });
    const fixed = products.find((p) => p.id === selection) ?? products.find((p) => p.canPurchase);
    const currentQuote = customActive && customQuote.data?.credits === validQuantity ? customQuote.data : undefined;
    const productId = customActive ? currentQuote?.productId : fixed?.id;
    const amount = customActive ? currentQuote?.amountFen : fixed?.amountFen;
    const currency = customActive ? custom?.currency : fixed?.currency;
    const { method, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId), currency);
    const payment = usePaymentOrderFlow({
        onGranted: async () => {
            await Promise.all([client.invalidateQueries({ queryKey: ["wallet"] }), client.invalidateQueries({ queryKey: ["credit-shop-products", userId] })]);
        },
    });
    const purchasable = customActive ? Boolean(currentQuote) : Boolean(fixed?.canPurchase && (!userId || account.data));
    function buy() {
        if (!productId || amount === undefined || !purchasable) return;
        if (!userId) {
            navigate("/login?next=" + encodeURIComponent(location.pathname + location.search));
            return;
        }
        if (method && quote(amount))
            void payment.start(productId, method.providerId, method.method, {
                expectedAmountFen: amount,
                ...(currentQuote ? { customCredits: currentQuote.credits } : {}),
            });
    }
    const retail = (p: CreditPack) => displayPrice(p.amountFen, p.currency, displayCurrency, exchangeRate);
    return (
        <section className="pricing-shop" aria-label={t("creator.packTitle")}>
            <h2>{t("creator.packTitle")}</h2>
            <p>{t("creator.packIntro")}</p>
            <div className="pricing-notice">{t("creator.rate")}</div>
            {catalog.isPending && !account.data && <Spin />}
            {catalog.isError && <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />}
            {account.isError && <Alert type="error" title={account.error.message} action={<Button onClick={() => void account.refetch()}>{t("common.retry")}</Button>} />}
            {catalog.isSuccess && !products.length && !custom && <EmptyState description={t("creator.noCreditPacks")} />}
            <div className="pricing-grid pricing-packs">
                {products.map((p) => (
                    <article key={p.id} className="pricing-card pricing-pack">
                        <small>{t("creator.payOnce")}</small>
                        <h3>{p.name}</h3>
                        <strong className="pricing-amount">{retail(p)}</strong>
                        <b className="pricing-credits">{t("account.wallet.topup.creditsValue", { amount: formatCredits(p.creditsMicrocredits) })}</b>
                        {p.creditsMicrocredits > 0 && <span>{t("creator.pricePerCredit", { amount: formatPaymentAmount(p.amountFen / (p.creditsMicrocredits / 1_000_000), p.currency) })}</span>}
                        {displayCurrency && displayCurrency !== p.currency && <span>{t("creator.billingAmount", { amount: formatPaymentAmount(p.amountFen, p.currency) })}</span>}
                        {p.description && <p>{p.description}</p>}
                        <button
                            className="pricing-primary"
                            type="button"
                            aria-pressed={!customActive && p.id === fixed?.id}
                            aria-controls="pricing-credit-checkout"
                            disabled={!p.canPurchase}
                            onClick={() => {
                                setSelection(p.id);
                                checkout.current?.focus({ preventScroll: true });
                                checkout.current?.scrollIntoView({ block: "center" });
                            }}
                        >
                            {t(p.canPurchase ? "creator.choosePack" : "creator.saleUnavailable")}
                        </button>
                    </article>
                ))}
            </div>
            {(fixed || custom) && (
                <div className="pricing-custom" data-custom={Boolean(custom)}>
                    {custom && (
                        <div className="pricing-custom-entry">
                            <h3>
                                <label htmlFor="pricing-custom-credits">{t("creator.customCredits")}</label>
                            </h3>
                            <input
                                id="pricing-custom-credits"
                                type="number"
                                inputMode="numeric"
                                min={custom.minCredits}
                                max={custom.maxCredits}
                                step={custom.stepCredits}
                                value={customQuantity ?? ""}
                                placeholder={custom.minCredits.toLocaleString(i18n.language)}
                                aria-invalid={customActive && customQuantity !== null && validQuantity === null}
                                onFocus={() => {
                                    setSelection(custom.productId);
                                    if (customQuantity === null) setCustomQuantity(custom.minCredits);
                                }}
                                onChange={(event) => {
                                    setSelection(custom.productId);
                                    const quantity = event.currentTarget.valueAsNumber;
                                    setCustomQuantity(Number.isNaN(quantity) ? null : quantity);
                                }}
                            />
                            <p>{t("creator.quantityRange", { min: custom.minCredits.toLocaleString(i18n.language), max: custom.maxCredits.toLocaleString(i18n.language), step: custom.stepCredits })}</p>
                            {customActive && customQuote.isError && <Alert type="error" title={customQuote.error.message} action={<Button onClick={() => void customQuote.refetch()}>{t("common.retry")}</Button>} />}
                        </div>
                    )}
                    <div className="pricing-checkout" id="pricing-credit-checkout" tabIndex={-1} ref={checkout}>
                        <div className="pricing-checkout-total" aria-live="polite">
                            <span>{t("creator.totalAtCheckout")}</span>
                            <strong>{amount !== undefined && currency ? displayPrice(amount, currency, displayCurrency, exchangeRate) : "—"}</strong>
                            <small>{customActive ? currentQuote && t("account.wallet.topup.creditsValue", { amount: formatCredits(currentQuote.creditsMicrocredits) }) : fixed?.name}</small>
                        </div>
                        <div className="pricing-checkout-actions">
                            {userId && picker}
                            {amount !== undefined && quoteHint(amount)}
                            {amount !== undefined && displayCurrency && currency && displayCurrency !== currency && <small>{t("creator.billingAmount", { amount: formatPaymentAmount(amount, currency) })}</small>}
                            <Button className="pricing-primary" type="primary" loading={payment.creating} disabled={!purchasable || amount === undefined || Boolean(userId && !quote(amount))} onClick={buy}>
                                {t(userId ? "creator.packBuy" : "creator.login")}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
            {(currentQuote || fixed) && <PricingReference initialCredits={(customActive ? (currentQuote?.creditsMicrocredits ?? 0) : (fixed?.creditsMicrocredits ?? 0)) / 1_000_000} />}
            {payment.dialog}
        </section>
    );
}
