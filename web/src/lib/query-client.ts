import { QueryClient } from "@tanstack/react-query";

export const appQueryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

const publicCatalogKeys = new Set(["production-library", "ltv-home-catalog"]);
const publicQueryKeys = new Set([
    ...publicCatalogKeys,
    "public-legal-terms",
    "public-membership-plans",
    "public-video-template-catalog",
    "public-content-toolbox-catalog",
    "public-video-template-rankings",
]);
for (const key of publicCatalogKeys) {
    // Published metadata is shared and small; returning from an editor must not
    // download the full catalog again after the normal five-minute collection.
    appQueryClient.setQueryDefaults([key], { staleTime: Infinity, gcTime: Infinity });
}

export function clearUserQueryCache(client: QueryClient) {
    // Public catalogs and registration terms are independent of the signed-in account.
    // Preserve active observers while canceling every account-scoped query.
    client.removeQueries({
        predicate: ({ queryKey }) => {
            const [key, clipId] = queryKey;
            const publicList = queryKey.length === 1 && typeof key === "string" && publicQueryKeys.has(key);
            const publicClips = queryKey.length === 2 && key === "public-video-template-clips" && typeof clipId === "string";
            return !publicList && !publicClips;
        },
    });
    client.getMutationCache().clear();
}
