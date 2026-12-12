import type { CreatorTool, VideoTemplateRankings } from "@/services/api/workbench";

export type TemplateChart = "hot" | "new";
export type DirectoryTemplate = { tool: CreatorTool; title: string; cover?: string; preview?: string; plays?: number; likes?: number; publishedAt?: string; heatStage?: string; ranks: Partial<Record<TemplateChart, number>> };

export function videoTemplateDirectory(tools: CreatorTool[], live?: VideoTemplateRankings): DirectoryTemplate[] {
    const positions = (slugs: string[]) => new Map(slugs.map((slug, index) => [slug, index + 1]));
    const hot = positions(live?.hot ?? []);
    const recent = positions(live?.new ?? []);
    return tools
        .filter((tool) => tool.kind === "video" && tool.videoUrl && tool.presets.length)
        .map((tool) => {
            const slug = tool.sourceSlug ?? "";
            const info = live?.templates?.[slug];
            return {
                tool,
                title: info?.title || tool.templateTitle || tool.name,
                cover: info?.coverUrl || tool.coverUrl,
                preview: info?.previewUrl || tool.previewUrl,
                plays: info?.plays ?? tool.plays,
                likes: info?.likes ?? tool.likes,
                publishedAt: info?.publishedAt ?? tool.publishedAt,
                heatStage: info?.heatStage ?? tool.heatStage,
                ranks: live ? { hot: hot.get(slug), new: recent.get(slug) } : (tool.ranks ?? {}),
            };
        });
}

export function rankedTemplates(rows: DirectoryTemplate[], chart: TemplateChart) {
    return rows.filter((row) => row.ranks[chart] !== undefined).sort((a, b) => a.ranks[chart]! - b.ranks[chart]!);
}

export function matchingTemplates(rows: DirectoryTemplate[], category: string, query: string, label: (key: string) => string, period = "", now = Date.now()) {
    const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length && !category && !period) return rows;
    const date = new Date(now);
    const today = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const periodStart = period === "month" ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) : period === "week" ? today - ((date.getUTCDay() + 6) % 7) * 86400000 : period === "today" ? today : undefined;
    return rows.filter(({ tool, title, publishedAt }) => {
        if (periodStart !== undefined && (!publishedAt || !(Date.parse(publishedAt) >= periodStart))) return false;
        const categories = tool.categories ?? [];
        if (category && !categories.includes(category)) return false;
        if (!words.length) return true;
        const text = [title, tool.name, tool.sourceSlug?.replaceAll("-", " "), tool.author, tool.subtitle, ...categories, ...categories.map(label), ...tool.presets.map((preset) => preset.name)].join(" ").toLocaleLowerCase();
        return words.every((word) => text.includes(word));
    });
}
