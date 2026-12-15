import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getPublicPlans } from "@/services/api/membership";
import { isStalledRead } from "@/services/api/request";

export const publicPlansQuery = queryOptions({
    queryKey: ["public-membership-plans"],
    queryFn: ({ signal }) => getPublicPlans(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
});

export function prefetchPublicPlans() {
    return appQueryClient.prefetchQuery(publicPlansQuery);
}
