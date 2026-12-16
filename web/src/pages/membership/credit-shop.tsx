import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Spin } from "antd";
import { Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { PaymentBrandIcon } from "@/components/payment-brand-icons";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { formatCredits } from "@/constant/credits";
import { formatPaymentAmount, getCustomCreditQuote, listPublicCreditPacks, listTopupProducts, type CreditPack } from "@/services/api/payments";
import { useUserStore } from "@/stores/use-user-store";
import { displayPrice, type DisplayCurrency } from "./pricing-offers";
import { tierLabel, usePricingScenario } from "./pricing-models";
import PricingReference from "./pricing-reference";

function buildQuickPresets(minCredits: number, maxCredits: number, stepCredits: number) {
    const candidates = [300, 1000, 4500, 11600, 5000, 20000, 50000];
    const valid = candidates.filter((v) => v >= minCredits && v <= maxCredits && (v - minCredits) % stepCredits === 0);
    const unique = [...new Set([minCredits, ...valid])].sort((a, b) => a - b);
    return unique.slice(0, 4);
}

export default function CreditShop({ displayCurrency, exchangeRate }: { displayCurrency?: DisplayCurrency; exchangeRate?: string }) {
    const { t, i18n } = useTranslation();
    const hydrated = useUserStore((state) => state.hydrated);
    const userId = useUserStore((state) => (state.hydrated ? state.user?.id : undefined));
    const client = useQueryClient();
    const location = useLocation();
    const navigate = useNavigate();
    const catalog = useQuery({ queryKey: ["public-credit-packs"], queryFn: ({ signal }) => listPublicCreditPacks(signal), staleTime: 15_000 });
    const account = useQuery({ queryKey: ["credit-shop-products", userId], queryFn: ({ signal }) => listTopupProducts(signal), enabled: Boolean(userId) });
    const products = account.data?.products.filter((p) => p.kind === "credits") ?? catalog.data?.products ?? [];
    const scenario = usePricingScenario(true);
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
    const { method, methods, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId), currency);
    const payment = usePaymentOrderFlow({
        onGranted: async () => {
            await Promise.all([client.invalidateQueries({ queryKey: ["wallet"] }), client.invalidateQueries({ queryKey: ["credit-shop-products", userId] })]);
        },
    });
    const purchasable = hydrated && (customActive ? Boolean(currentQuote) : Boolean(fixed?.canPurchase && (!userId || account.data)));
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
    const sampleCost = scenario.example?.unit;
    const sampleModel = scenario.model?.displayName || scenario.model?.modelKey || "视频模型";
    const sampleSpec = scenario.tier ? tierLabel(scenario.tier, "") : "720P";
    const estimateOutputs = (microcredits: number) => (sampleCost && microcredits > 0 ? Math.max(1, Math.floor(microcredits / sampleCost)) : 0);

    // 标出最推荐的项目创作主推档（靠近中间偏高档位）
    const featuredIndex = products.length >= 3 ? Math.min(2, products.length - 1) : products.length === 2 ? 1 : 0;
    const quickPresets = custom ? buildQuickPresets(custom.minCredits, custom.maxCredits, custom.stepCredits) : [];
    const sliderMax = custom ? Math.min(custom.maxCredits, Math.max(custom.minCredits * 20, 100000)) : 100000;
    const activeCreditsMicro = customActive ? (currentQuote?.creditsMicrocredits ?? 0) : (fixed?.creditsMicrocredits ?? 0);
    const activeCreditsCount = Math.round(activeCreditsMicro / 1_000_000);
    const activeUnitAmountFen = activeCreditsCount > 0 && amount !== undefined ? amount / activeCreditsCount : undefined;
    const nextTierTarget = quickPresets.find((preset) => preset > (customQuantity ?? custom?.minCredits ?? 0));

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
                {products.map((p, index) => {
                    const isFeatured = index === featuredIndex;
                    const isStarter = index === 0;
                    const estCount = estimateOutputs(p.creditsMicrocredits);
                    const isSelected = !customActive && p.id === fixed?.id;
                    return (
                        <article key={p.id} className={`pricing-card pricing-pack${isFeatured ? " is-featured" : ""}${isSelected ? " is-selected" : ""}`}>
                            <div className="pricing-pack-top-tags">
                                {isFeatured ? (
                                    <span className="pricing-pack-badge is-hot">
                                        <Sparkles size={11} aria-hidden />
                                        项目创作之选
                                    </span>
                                ) : isStarter ? (
                                    <small className="pricing-pack-subtle">体验尝鲜 · 按需即用</small>
                                ) : (
                                    <small className="pricing-pack-subtle">{t("creator.payOnce")}</small>
                                )}
                                {index > 0 && <span className={`pricing-pack-discount${isFeatured ? " is-hot" : ""}`}>超值积分包</span>}
                            </div>
                            <h3>{p.name}</h3>
                            <strong className="pricing-amount">{retail(p)}</strong>
                            <b className="pricing-credits">{t("account.wallet.topup.creditsValue", { amount: formatCredits(p.creditsMicrocredits) })}</b>
                            {p.creditsMicrocredits > 0 && <span>{t("creator.pricePerCredit", { amount: formatPaymentAmount(p.amountFen / (p.creditsMicrocredits / 1_000_000), p.currency) })}</span>}
                            {displayCurrency && displayCurrency !== p.currency && <span>{t("creator.billingAmount", { amount: formatPaymentAmount(p.amountFen, p.currency) })}</span>}
                            {estCount > 0 && (
                                <div className="pricing-pack-estimate">
                                    约 <strong>{estCount.toLocaleString(i18n.language)}</strong> 个生成结果 · {sampleModel} {sampleSpec}
                                </div>
                            )}
                            {p.description && <p>{p.description}</p>}
                            <button
                                className={`pricing-primary${isFeatured ? " is-hot" : ""}`}
                                type="button"
                                aria-pressed={isSelected}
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
                            {methods.length > 0 && (
                                <ul className="pricing-payment-brands pricing-pack-brands" aria-label={t("creator.method")}>
                                    {methods.map((item) => (
                                        <li key={item.key} title={item.name}>
                                            <PaymentBrandIcon providerId={item.providerId} icon={item.icon} compact />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </article>
                    );
                })}
            </div>
            {(fixed || custom) && (
                <div className="pricing-custom pricing-custom-split" data-custom={Boolean(custom)}>
                    {custom && (
                        <div className="pricing-custom-entry">
                            <div className="pricing-custom-heading">
                                <h3>
                                    <label htmlFor="pricing-custom-credits">{t("creator.customCredits")}</label>
                                </h3>
                                <span>{custom.minCredits.toLocaleString(i18n.language)} 积分起购</span>
                            </div>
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
                            <input
                                type="range"
                                className="pricing-custom-slider"
                                aria-label="自定义积分数量滑块"
                                min={custom.minCredits}
                                max={sliderMax}
                                step={custom.stepCredits}
                                value={Math.min(sliderMax, Math.max(custom.minCredits, customQuantity ?? custom.minCredits))}
                                onChange={(event) => {
                                    setSelection(custom.productId);
                                    setCustomQuantity(Number(event.currentTarget.value));
                                }}
                            />
                            {quickPresets.length > 0 && (
                                <div className="pricing-custom-presets" role="group" aria-label="快捷积分档位">
                                    {quickPresets.map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            className={customActive && customQuantity === preset ? "is-active" : ""}
                                            onClick={() => {
                                                setSelection(custom.productId);
                                                setCustomQuantity(preset);
                                            }}
                                        >
                                            {preset.toLocaleString(i18n.language)} 积分
                                        </button>
                                    ))}
                                </div>
                            )}
                            <p>
                                {t("creator.quantityRange", { min: custom.minCredits.toLocaleString(i18n.language), max: custom.maxCredits.toLocaleString(i18n.language), step: custom.stepCredits })}
                                {nextTierTarget && customActive ? ` · 再增加 ${(nextTierTarget - (customQuantity ?? custom.minCredits)).toLocaleString(i18n.language)} 积分达到 ${nextTierTarget.toLocaleString(i18n.language)} 档位` : ""}
                            </p>
                            {customActive && customQuote.isError && <Alert type="error" title={customQuote.error.message} action={<Button onClick={() => void customQuote.refetch()}>{t("common.retry")}</Button>} />}
                        </div>
                    )}
                    <div className="pricing-checkout pricing-checkout-summary" id="pricing-credit-checkout" tabIndex={-1} ref={checkout}>
                        <div className="pricing-summary-title">你的积分清单</div>
                        <dl className="pricing-summary-rows">
                            <div>
                                <dt>已选方案</dt>
                                <dd>{customActive ? `自定义 ${activeCreditsCount.toLocaleString(i18n.language)} 积分` : fixed?.name || "—"}</dd>
                            </div>
                            {activeUnitAmountFen !== undefined && currency && (
                                <div>
                                    <dt>当前积分单价</dt>
                                    <dd>{formatPaymentAmount(activeUnitAmountFen, currency)} / 积分</dd>
                                </div>
                            )}
                            {activeCreditsMicro > 0 && sampleCost && (
                                <div>
                                    <dt>预计可生成</dt>
                                    <dd>
                                        约 {estimateOutputs(activeCreditsMicro).toLocaleString(i18n.language)} 个结果（{sampleModel}）
                                    </dd>
                                </div>
                            )}
                            <div className="pricing-summary-total-row">
                                <dt>{t("creator.totalAtCheckout")}</dt>
                                <dd>{amount !== undefined && currency ? displayPrice(amount, currency, displayCurrency, exchangeRate) : "—"}</dd>
                            </div>
                        </dl>
                        <div className="pricing-checkout-actions">
                            {userId && picker}
                            {amount !== undefined && quoteHint(amount)}
                            {amount !== undefined && displayCurrency && currency && displayCurrency !== currency && <small>{t("creator.billingAmount", { amount: formatPaymentAmount(amount, currency) })}</small>}
                            <Button className="pricing-primary" type="primary" loading={payment.creating} disabled={!purchasable || amount === undefined || Boolean(userId && !quote(amount))} onClick={buy}>
                                {t(userId ? "creator.packBuy" : "creator.login")}
                            </Button>
                            {methods.length > 0 && (
                                <ul className="pricing-payment-brands pricing-pack-brands" aria-label={t("creator.method")}>
                                    {methods.map((item) => (
                                        <li key={item.key} title={item.name}>
                                            <PaymentBrandIcon providerId={item.providerId} icon={item.icon} compact />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}
            {(currentQuote || fixed) && <PricingReference initialCredits={(customActive ? (currentQuote?.creditsMicrocredits ?? 0) : (fixed?.creditsMicrocredits ?? 0)) / 1_000_000} />}
            {payment.dialog}
        </section>
    );
}
