import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getPublicPlans, type PublicPlans } from "@/services/api/membership";
import { apiBaseURL, isStalledRead } from "@/services/api/request";
import { pagePlansElement, parsePagePlans } from "./page-plans";

// Only a direct visit served by our own backend carries the public catalog.
// Consume it once. Subsequent refreshes and SPA transitions use the live API.
function takePagePlans(): PublicPlans | undefined {
    if (apiBaseURL !== "/api") return;
    const script = pagePlansElement();
    if (!script) return;
    script.remove();
    return parsePagePlans(script);
}

export const publicPlansQuery = queryOptions({
    queryKey: ["public-membership-plans"],
    queryFn: ({ signal }) => takePagePlans() ?? getPublicPlans(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
});

export async function prefetchPublicPlans() {
    // Leave the embedded quote for the page, even if route preloading finishes first.
    if (apiBaseURL === "/api" && pagePlansElement()) return;
    const query = appQueryClient.getQueryCache().find({ queryKey: publicPlansQuery.queryKey, exact: true });
    // Restoring a session may warm the current route after its quote has gone stale.
    if (query?.isActive() && query.state.status === "success") return;
    return appQueryClient.prefetchQuery(publicPlansQuery);
}
