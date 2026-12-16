import type { PublicPlans } from "@/services/api/membership";

export function pagePlansElement() {
    if (typeof document === "undefined") return;
    return document.head?.querySelector('script#public-membership-plans[type="application/json"]');
}

export function parsePagePlans(script: Element): PublicPlans | undefined {
    try {
        const data = JSON.parse(script.textContent || "");
        if (!Array.isArray(data?.plans) || typeof data.usdCnyRate !== "string") return;
        if (
            !data.plans.every(
                (plan: PublicPlans["plans"][number]) =>
                    typeof plan?.id === "string" &&
                    plan.id &&
                    typeof plan.name === "string" &&
                    typeof plan.description === "string" &&
                    plan.enabled === true &&
                    (plan.family === "creator" || plan.family === "home") &&
                    (plan.currency === "CNY" || plan.currency === "USD") &&
                    typeof plan.creditsAtPurchase === "boolean" &&
                    [plan.monthlyAmountFen, plan.quarterlyAmountFen, plan.annualAmountFen, plan.monthlyCreditsMicrocredits, plan.concurrentTasks, plan.storageBytes].every((n) => Number.isSafeInteger(n) && n >= 0) &&
                    [plan.monthlyProductId, plan.quarterlyProductId, plan.annualProductId].every((id) => typeof id === "string"),
            )
        )
            return;
        return data;
    } catch {
        // Invalid HTML data is never used to quote a purchase.
        return;
    }
}
