import { estimatePaymentCharge, formatPaymentAmount, parsePaymentRateMicros } from "@/lib/payment-options";
import type { MembershipPlan } from "@/services/api/membership";
import type { PublicChannelModelPriceTier } from "@/services/api/logical-models";

export type DisplayCurrency = "CNY" | "USD";
export const periods = [
    { months: 12, label: "creator.year" },
    { months: 3, label: "creator.quarter" },
    { months: 1, label: "creator.month" },
] as const;

export function pricingSelection(params: URLSearchParams, exchangeRate?: string) {
    const shopMode = params.get("purchase") === "credits";
    const homeMode = !shopMode && params.get("audience") === "home";
    const teamMode = !shopMode && !homeMode && (params.get("audience") === "team" || Boolean(params.get("teamId")));
    const period = Number(params.get("months")) || 12;
    const months = homeMode ? 3 : periods.some((p) => p.months === period) ? period : 12;
    const displayCurrency: DisplayCurrency | undefined = parsePaymentRateMicros(exchangeRate) ? (params.get("currency") === "USD" ? "USD" : "CNY") : undefined;
    return { shopMode, homeMode, teamMode, months, displayCurrency };
}

export function visiblePlans(plans: MembershipPlan[], selection: ReturnType<typeof pricingSelection>) {
    const { homeMode, teamMode, months } = selection;
    return plans.filter((plan) => (plan.family === "home") === homeMode && (!teamMode || plan.creditsAtPurchase) && offer(plan, months).price > 0);
}

export function offer(plan: MembershipPlan, months: number) {
    if (months === 3) return { price: plan.quarterlyAmountFen, id: plan.quarterlyProductId };
    if (months === 12) return { price: plan.annualAmountFen, id: plan.annualProductId };
    return { price: plan.monthlyAmountFen, id: plan.monthlyProductId };
}

export function periodCredits(plan: MembershipPlan, months: number, seats: number) {
    return plan.creditsAtPurchase ? offer(plan, months).price * seats : (plan.monthlyCreditsMicrocredits * months) / 1_000_000;
}

/** A lower invoice that also delivers fewer credits is not a discount on equivalent benefits. */
export function discountPercent(plan: MembershipPlan, months: number) {
    const reference = plan.monthlyAmountFen * months;
    const { price } = offer(plan, months);
    if (months === 1 || plan.creditsAtPurchase || !reference || !price || price >= reference) return 0;
    return Math.floor(((reference - price) * 100) / reference);
}

export function displayPrice(minor: number, source: string, display: DisplayCurrency | undefined, rate?: string) {
    const converted = estimatePaymentCharge(minor, source, display ?? source, rate);
    return formatPaymentAmount(converted?.amountFen ?? minor, converted?.currency ?? source);
}

/** The catalog already applies the viewer's group pricing. Usage-based tiers have no fixed output count. */
export function exampleCost(tier: Pick<PublicChannelModelPriceTier, "unitPriceMicrocredits" | "billingMode">, seconds?: number) {
    if (tier.unitPriceMicrocredits <= 0) return undefined;
    if (tier.billingMode === "fixed_request") return tier.unitPriceMicrocredits;
    if (tier.billingMode === "per_second" && seconds && seconds > 0) return tier.unitPriceMicrocredits * seconds;
    return undefined;
}
