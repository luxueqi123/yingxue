import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getPublicPlans, type PublicPlans } from "@/services/api/membership";
import { apiBaseURL, isStalledRead } from "@/services/api/request";

// Only a direct visit served by our own backend carries the public catalog.
// Consume it once. Subsequent refreshes and SPA transitions use the live API.
function takePagePlans(): PublicPlans | undefined {
    if (apiBaseURL !== "/api" || typeof document === "undefined") return;
    const script = document.head?.querySelector('script#public-membership-plans[type="application/json"]');
    if (!script) return;
    script.remove();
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

export const publicPlansQuery = queryOptions({
    queryKey: ["public-membership-plans"],
    queryFn: ({ signal }) => takePagePlans() ?? getPublicPlans(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
});

export function prefetchPublicPlans() {
    return appQueryClient.prefetchQuery(publicPlansQuery);
}
