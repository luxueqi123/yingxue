import { queryOptions } from "@tanstack/react-query";
import { appQueryClient } from "@/lib/query-client";
import { getCreatorTools } from "@/services/api/creator-catalog";

export const videoTemplateCatalogQuery = queryOptions({
    queryKey: ["public-video-template-catalog"],
    queryFn: ({ signal }) => getCreatorTools(signal, true),
    staleTime: 60_000,
});

export const contentToolboxCatalogQuery = queryOptions({
    queryKey: ["public-content-toolbox-catalog"],
    queryFn: ({ signal }) => getCreatorTools(signal, false),
    staleTime: 60_000,
});

export function startVideoTemplateCatalog() {
    void appQueryClient.prefetchQuery(videoTemplateCatalogQuery);
    return null;
}

export function startContentToolboxCatalog() {
    void appQueryClient.prefetchQuery(contentToolboxCatalogQuery);
    return null;
}
