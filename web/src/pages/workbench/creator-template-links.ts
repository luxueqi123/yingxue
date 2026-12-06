import type { CreatorTool } from "@/services/api/workbench";

export function creatorWorkbenchPath(tool: CreatorTool, presetId?: string, clipId?: string) {
    const query = new URLSearchParams({ tool: tool.id });
    if (presetId) query.set("preset", presetId);
    if (tool.kind === "video" && tool.videoUrl) query.set("remix", "1");
    if (clipId) query.set("clip", clipId);
    return `/toolbox/${tool.kind}?${query}`;
}

export function creatorTemplatePath(id: string, presetId?: string, clipId?: string) {
    const path = `/video-templates/${encodeURIComponent(id)}`;
    const query = new URLSearchParams();
    if (presetId) query.set("preset", presetId);
    if (clipId) query.set("clip", clipId);
    return query.size ? `${path}?${query}` : path;
}

export function relatedVideoTemplates(selected: CreatorTool, tools: CreatorTool[]) {
    const categories = new Set(selected.categories);
    return tools
        .filter((tool) => tool.id !== selected.id && tool.kind === "video" && tool.videoUrl && tool.presets.length)
        .map((tool) => ({ tool, overlap: (tool.categories ?? []).filter((category) => categories.has(category)).length }))
        .filter(({ overlap }) => overlap > 0)
        .sort((a, b) => b.overlap - a.overlap)
        .slice(0, 4)
        .map(({ tool }) => tool);
}
