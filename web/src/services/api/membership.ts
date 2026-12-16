import type { PaymentCurrency } from "./payments";
import { http } from "./request";

export type MembershipPlan = {
    family?: "creator" | "home";
    currency?: "CNY" | "USD";
    id: string;
    name: string;
    description: string;
    version: number;
    enabled: boolean;
    sortOrder: number;
    monthlyAmountFen: number;
    quarterlyAmountFen: number;
    annualAmountFen: number;
    monthlyCreditsMicrocredits: number;
    creditsAtPurchase: boolean;
    concurrentTasks: number;
    storageBytes: number;
    creditGraceDays: number;
    monthlyProductId: string;
    quarterlyProductId: string;
    annualProductId: string;
};
export type MembershipSubscription = {
    id: string;
    planName: string;
    planVersion: number;
    startsAt: string;
    endsAt: string;
    months: number;
    grantedCycles: number;
    nextGrantAt?: string;
    paymentOrderId: string;
};
export type MembershipLot = {
    id: string;
    name: string;
    availableMicrocredits: number;
    reservedMicrocredits: number;
    expiresAt: string;
};
export type HomeEntitlement = { active: boolean; trialEligible: boolean; trialMonths: number; endsAt?: string; source?: string };
export type ProjectHomeModel = { channelId: string; modelId: string };
const homeProjectPath = (projectId: string) => "/membership/home/projects/" + encodeURIComponent(projectId);
export const getProjectHomeModel = (id: string, signal?: AbortSignal) => http.get<{ binding: ProjectHomeModel | null }>(homeProjectPath(id), { signal });
export const setProjectHomeModel = (id: string, binding: ProjectHomeModel) => http.put<{ binding: ProjectHomeModel }>(homeProjectPath(id), binding);
export const clearProjectHomeModel = (id: string) => http.delete<{ binding: null }>(homeProjectPath(id));
export type RenewalQuote = { amountFen: number; currency: string; settlementAmountMinor: number; settlementCurrency: string; months: number };
export type MembershipRenewal = {
    id: string;
    productId: string;
    planName: string;
    months: number;
    amountFen: number;
    currency: string;
    settlementAmountMinor: number;
    settlementCurrency: string;
    status: string;
    approvalUrl?: string;
    nextBillingAt?: string;
};
export type Membership = {
    plans: MembershipPlan[];
    active: MembershipPlan | null;
    subscriptions: MembershipSubscription[];
    lots: MembershipLot[];
    home?: HomeEntitlement;
    renewal?: MembershipRenewal | null;
    renewalProvider?: { id: string } | null;
    membershipCardsEnabled?: boolean;
};
export const startHomeTrial = () => http.post<{ home: HomeEntitlement }>("/membership/home/trial");
export const quoteMembershipRenewal = (productId: string, signal?: AbortSignal) => http.post<RenewalQuote>("/membership/renewals/quote", { productId }, { signal });
export const createMembershipRenewal = (productId: string, quote: RenewalQuote, idempotencyKey: string) =>
    http.post<{ renewal: MembershipRenewal }>("/membership/renewals", { productId, expectedAmountFen: quote.amountFen, expectedSettlementAmountMinor: quote.settlementAmountMinor, currency: quote.settlementCurrency, idempotencyKey });
export const syncMembershipRenewal = (id: string, signal?: AbortSignal) => http.get<{ renewal: MembershipRenewal }>("/membership/renewals/" + encodeURIComponent(id), { signal });
export const cancelMembershipRenewal = (id: string) => http.delete<{ renewal: MembershipRenewal }>("/membership/renewals/" + encodeURIComponent(id));
export type MembershipPlanInput = Omit<MembershipPlan, "id" | "monthlyProductId" | "quarterlyProductId" | "annualProductId">;
export type PublicPlans = { plans: MembershipPlan[]; usdCnyRate?: string };
export const getPublicPlans = (signal?: AbortSignal) => http.get<PublicPlans>("/public/membership-plans", { signal, session: "shared", smallResponse: true });
export const getMembership = (signal?: AbortSignal) => http.get<Membership>("/membership", { signal });
export const getAdminMembershipPlans = (signal?: AbortSignal) => http.get<{ plans: MembershipPlan[] }>("/admin/membership/plans", { signal });
export const saveMembershipPlan = (id: string | undefined, input: MembershipPlanInput) =>
    id ? http.patch<{ plan: MembershipPlan }>(`/admin/membership/plans/${encodeURIComponent(id)}`, input) : http.post<{ plan: MembershipPlan }>("/admin/membership/plans", input);

export type MembershipPeriod = { productName: string; membershipGroup: string; startsAt: string; endsAt: string };
export type MembershipStatus = { salesEnabled: boolean; baseGroup: string; periods: MembershipPeriod[] };
export const getMembershipCardStatus = (signal?: AbortSignal) => http.get<MembershipStatus>("/payments/membership", { signal });
export const setMembershipSales = (enabled: boolean) => http.put("/admin/payments/membership/sales", { enabled });
export const membershipTerms = { week: "周卡", month: "月卡", quarter: "季卡", year: "年卡" } as const;
export type MembershipTerm = keyof typeof membershipTerms;
export function saveMembershipCard(term: MembershipTerm, input: { enabled: boolean; amountFen: number; currency: PaymentCurrency; creditsMicrocredits: number; membershipGroup: string }) {
    return http.put(`/admin/payments/membership/cards/${term}`, input);
}
