import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, ChevronRight, Gift } from "lucide-react";
import { Link } from "react-router";
import { PaymentBrandIcon } from "@/components/payment-brand-icons";
import { formatCredits } from "@/constant/credits";
import { formatStorageCapacity } from "@/lib/account-storage-usage";
import type { PaymentOption, estimatePaymentCharge } from "@/lib/payment-options";
import type { MembershipPlan } from "@/services/api/membership";
import { formatPaymentAmount } from "@/services/api/payments";
import { discountPercent, displayPrice, offer, periodCredits, type DisplayCurrency } from "./pricing-offers";
import { tierLabel, type PricingScenario } from "./pricing-models";

type PlanCardProps = {
    plan: MembershipPlan;
    months: number;
    seats?: number;
    seatControl?: ReactNode;
    displayCurrency?: DisplayCurrency;
    exchangeRate?: string;
    scenario: PricingScenario;
    settlement: ReturnType<typeof estimatePaymentCharge>;
    methods: PaymentOption[];
    quoteHint: ReactNode;
    children: ReactNode;
};

export function PlanCard({ plan, months, seats, seatControl, displayCurrency, exchangeRate, scenario, settlement, methods, quoteHint, children }: PlanCardProps) {
    const { t, i18n } = useTranslation();
    const format = (value: number) => value.toLocaleString(i18n.language);
    const count = seats ?? 1;
    const { price } = offer(plan, months);
    const currency = plan.currency ?? "CNY";
    const money = (amount: number) => displayPrice(amount, currency, displayCurrency, exchangeRate);
    const perSeatAllowance = periodCredits(plan, months, 1);
    const allowance = periodCredits(plan, months, count);
    const unit = t(months === 12 ? "creator.yearUnit" : months === 3 ? "creator.quarterUnit" : "creator.monthUnit");
    const savings = discountPercent(plan, months);
    const model = scenario.model;
    const tier = scenario.tier;
    const example = scenario.example;
    const modelName = model?.displayName || model?.modelKey;
    const spec = tier ? tierLabel(tier, "") : "";
    const sample = [modelName, spec && !modelName?.toLowerCase().includes(spec.toLowerCase()) && spec, example?.seconds && !tier?.selector?.videoSeconds && !tier?.videoSeconds && `${example.seconds} s`].filter(Boolean).join(" · ");
    const sampleCost = example?.unit;
    const estimatedOutputs = sampleCost ? format(Math.floor((allowance * 1_000_000) / sampleCost)) : "";
    const featured = ["yingxue-creator-deluxe", "yingxue-creator-ultimate"].includes(plan.id);
    const benefits = [
        t(seats ? "creator.sharedWallet" : "creator.accountWallet"),
        seats ? t("creator.perSeat", { price: money(price), count }) : t("creator.concurrent", { count: plan.concurrentTasks }),
        ...(!seats && plan.storageBytes > 0 ? [formatStorageCapacity(plan.storageBytes) + " " + t("creator.storage")] : []),
    ];
    return (
        <article className="pricing-card pricing-plan-card" data-plan={plan.id}>
            {featured && sampleCost ? (
                <div className="pricing-plan-banner">
                    <span>{sample}</span>
                    <strong>{t("creator.modelUnit", { amount: formatCredits(sampleCost) })}</strong>
                </div>
            ) : (
                <div className="pricing-plan-banner-space" aria-hidden />
            )}
            <div className="pricing-plan-body">
                <div className="pricing-card-name">
                    <h2>{plan.name}</h2>
                    {savings > 0 && <span className="pricing-saving">{t("creator.savePercent", { percent: savings })}</span>}
                </div>
                <div className="pricing-price-row">
                    <strong className="pricing-amount">{money(price)}</strong>
                    <span title={t("creator.perPeriod", { months })}>
                        / {unit}
                        {seats && " / " + t("creator.seatUnit")}
                    </span>
                </div>
                {savings > 0 && <s className="pricing-original-price">{money(plan.monthlyAmountFen * months)}</s>}
                {months > 1 && <p className="pricing-month-equivalent">{t("creator.monthlyEquivalent", { amount: money(Math.round(price / months)) })}</p>}
                <div className="pricing-plan-allowance">
                    <p className="pricing-period-credits">
                        <strong>{format(seats ? perSeatAllowance : allowance)}</strong>
                        <span>{t("creator.planCreditUnit", { unit })}</span>
                        {seats ? <span> / {t("creator.seatUnit")}</span> : null}
                    </p>
                    <p>{plan.creditsAtPurchase ? t(seats ? "creator.teamCredit" : "creator.personalCredit", { amount: format(allowance) }) : t("creator.monthlyCredit", { amount: formatCredits(plan.monthlyCreditsMicrocredits) })}</p>
                </div>
                <div className="pricing-plan-estimate" aria-live="polite">
                    {sampleCost ? (
                        <>
                            <strong>{t(model?.capability === "video" ? "creator.estimatedVideos" : "creator.estimatedImages", { count: estimatedOutputs })}</strong>
                            <span>{sample}</span>
                            <span>{t("creator.modelUnit", { amount: formatCredits(sampleCost) })}</span>
                            <small>{t("creator.modelSampleNote")}</small>
                        </>
                    ) : (
                        <span>{t(scenario.catalog.isPending ? "creator.modelQuoteLoading" : model ? "creator.usagePricing" : "creator.noModels")}</span>
                    )}
                </div>
                <div className="pricing-card-actions">
                    {plan.description && <p>{plan.description}</p>}
                    {seats && (
                        <div className="pricing-seat-total">
                            {seatControl}
                            <span>
                                {t("creator.perSeat", { price: money(price), count })} · {money(price * count)}
                            </span>
                        </div>
                    )}
                    {settlement ? <strong className="pricing-actual-charge">{t("creator.settlementAmount", { amount: formatPaymentAmount(settlement.amountFen, settlement.currency) })}</strong> : quoteHint}
                    {children}
                    {methods.length > 0 && (
                        <ul className="pricing-payment-brands" aria-label={t("creator.method")}>
                            {methods.map((method) => (
                                <li key={method.key} title={method.name}>
                                    <span className="sr-only">{method.name}</span>
                                    <PaymentBrandIcon providerId={method.providerId} icon={method.icon} compact />
                                </li>
                            ))}
                        </ul>
                    )}
                    <Link className="pricing-extra-credits" to={displayCurrency === "USD" ? "/pricing?purchase=credits&currency=USD" : "/pricing?purchase=credits"}>
                        {t("creator.packLink")}
                        <ChevronRight aria-hidden size={12} />
                    </Link>
                    {plan.id === "yingxue-creator-ultimate" && (
                        <Link className="pricing-extra-credits" to="/help#sales">
                            {t("creator.contactSales")}
                            <ChevronRight aria-hidden size={12} />
                        </Link>
                    )}
                </div>
            </div>
            <section className="pricing-benefits" aria-label={t("creator.coreBenefits")}>
                <h3>
                    <Gift aria-hidden size={15} />
                    {t("creator.coreBenefits")}
                </h3>
                <div className="pricing-benefit-box">
                    <strong>{t("creator.planDetails")}</strong>
                    <ul>
                        {benefits.map((benefit) => (
                            <li key={benefit}>
                                <Check aria-hidden size={14} />
                                {benefit}
                            </li>
                        ))}
                    </ul>
                </div>
                <details className="pricing-plan-details">
                    <summary>
                        {t("creator.pricingMoreBenefits")}
                        <ChevronDown aria-hidden size={15} />
                    </summary>
                    <ul>
                        <li>
                            <Check aria-hidden size={14} />
                            {t("creator.aboutBillingQuote")}
                        </li>
                        <li>
                            <Check aria-hidden size={14} />
                            {t("creator.aboutBillingFailed")}
                        </li>
                        {seats ? (
                            <li>
                                <Check aria-hidden size={14} />
                                {t("creator.helpTeam")}
                            </li>
                        ) : (
                            <li>
                                <Check aria-hidden size={14} />
                                {t("creator.aboutBillingEditing")}
                            </li>
                        )}
                    </ul>
                </details>
            </section>
        </article>
    );
}
