import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getCreatorTools } from "@/services/api/creator-catalog";

// The production gateway may reuse an anonymous response for 20 seconds.
// Keep the combined freshness window within the catalog's 60-second limit.
const catalogStaleTime = 40_000;

export const videoTemplateCatalogQuery = queryOptions({
    queryKey: ["public-video-template-catalog"],
    queryFn: ({ signal }) => getCreatorTools(signal, true),
    staleTime: catalogStaleTime,
});

export const contentToolboxCatalogQuery = queryOptions({
    queryKey: ["public-content-toolbox-catalog"],
    queryFn: ({ signal }) => getCreatorTools(signal, false),
    staleTime: catalogStaleTime,
});

export function startVideoTemplateCatalog() {
    void appQueryClient.prefetchQuery(videoTemplateCatalogQuery);
    return null;
}

export function startContentToolboxCatalog() {
    void appQueryClient.prefetchQuery(contentToolboxCatalogQuery);
    return null;
}
