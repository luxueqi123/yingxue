import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getPublicPlans } from "@/services/api/membership";

export const publicPlansQuery = queryOptions({
    queryKey: ["public-membership-plans"],
    queryFn: ({ signal }) => getPublicPlans(signal),
    staleTime: 15_000,
});

export function prefetchPublicPlans() {
    return appQueryClient.prefetchQuery(publicPlansQuery);
}
