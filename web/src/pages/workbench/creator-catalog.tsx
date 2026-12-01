import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Input, Select, Spin } from "antd";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { getCreatorTools, type CreatorTool } from "@/services/api/workbench";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { workbenchCategoryLabel } from "./workbench-catalog";

const drama = ["drama-character", "drama-scene", "storyboard", "short-video", "enhancement", "people", "scene"];
const shop = ["product", "ecommerce"];
function toolGroup(category: string) {
    return drama.includes(category) ? "drama" : shop.includes(category) ? "shop" : "more";
}

const nativeDirections = { image: ["standard", "composition", "detail"], video: ["standard", "emotion", "continuity"] } as const;

function CatalogCard({ tool, direction, preview, onPreview }: { tool: CreatorTool; direction: string; preview: boolean; onPreview: () => void }) {
    const { t } = useTranslation();
    const [presetId, setPresetId] = useState("");
    const preset = tool.presets.find((p) => p.id === presetId) ?? tool.presets.find((p) => p.direction === direction) ?? tool.presets[0];
    const query = new URLSearchParams({ tool: tool.id });
    if (preset) query.set("preset", preset.id);
    if (tool.videoUrl && tool.kind === "video") query.set("remix", "1");
    return (
        <article className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface">
            {tool.videoUrl && preview ? (
                <video autoPlay controls playsInline preload="metadata" className="aspect-video w-full object-contain" poster={tool.coverUrl} src={tool.videoUrl} />
            ) : tool.videoUrl ? (
                <button type="button" aria-label={`${t("creator.play")} · ${tool.name}`} onClick={onPreview} className="relative grid aspect-video place-items-center bg-black text-white">
                    {tool.coverUrl && <img loading="lazy" alt="" src={tool.coverUrl} className="absolute inset-0 size-full object-cover" />}
                    <span className="relative rounded-full bg-black/70 px-4 py-2">{t("creator.play")}</span>
                </button>
            ) : tool.coverUrl ? (
                <img loading="lazy" alt="" src={tool.coverUrl} className="aspect-video w-full object-cover" />
            ) : null}
            <div className="flex flex-1 flex-col gap-3 p-4">
                <h2 className="font-semibold">{tool.name}</h2>
                {tool.subtitle && <p className="text-sm text-foreground/75">{tool.subtitle}</p>}
                {tool.author && (
                    <span className="text-sm text-foreground/65">
                        {t("creator.source")} · {tool.author}
                    </span>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2">
                    {tool.presets.length > 1 && <Select aria-label={`${tool.name} · ${t("creator.preset")}`} size="small" value={preset?.id} onChange={setPresetId} options={tool.presets.map((p) => ({ value: p.id, label: p.name }))} />}
                    <Link to={`/toolbox/${tool.kind}?${query}`}>{tool.kind === "video" && tool.videoUrl ? t("creator.remix") : t("creator.use")} →</Link>
                </div>
            </div>
        </article>
    );
}

export default function CreatorCatalog({ videoOnly = false }: { videoOnly?: boolean }) {
    const { t } = useTranslation();
    const result = useQuery({ queryKey: ["creator-tool-catalog"], queryFn: ({ signal }) => getCreatorTools(signal), staleTime: 60_000 });
    const [params, setParams] = useSearchParams();
    const [preview, setPreview] = useState("");
    const [query, setQuery] = useState("");
    const edit = (fields: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [k, v] of Object.entries(fields)) {
            if (v) next.set(k, v);
            else next.delete(k);
        }
        setParams(next, { replace: true });
        setPreview("");
    };
    const rows = (result.data?.tools ?? []).filter((t) => !videoOnly || (t.kind === "video" && t.presets.length && t.videoUrl));
    const groups = [
        { id: "drama", label: t("creator.drama") },
        { id: "shop", label: t("creator.shop") },
        { id: "more", label: t("creator.more") },
    ].filter((g) => rows.some((t) => toolGroup(t.categoryId) === g.id));
    const group = groups.find((g) => g.id === params.get("group"))?.id ?? groups[0]?.id;
    const kinds = rows.filter((t) => toolGroup(t.categoryId) === group);
    const items = kinds.filter((t) => videoOnly || !params.get("kind") || t.kind === params.get("kind"));
    const categories = Array.from(new Set(items.map((t) => t.categoryId)));
    const category = categories.find((c) => c === params.get("category"));
    const term = query.trim().toLocaleLowerCase();
    const visible = items.filter((t) => (!category || t.categoryId === category) && (!term || [t.name, t.subtitle, ...t.presets.map((p) => p.name)].join(" ").toLocaleLowerCase().includes(term)));
    const directionKind = videoOnly || params.get("kind") === "video" ? "video" : "image";
    const supported = nativeDirections[directionKind].filter((d) => visible.some((tool) => tool.kind === directionKind && tool.presets.some((p) => p.direction === d)));
    const activeDirection = supported.find((d) => d === params.get(directionKind + "Style")) ?? supported[0] ?? "";
    return (
        <WorkspacePage>
            <div className="mx-auto max-w-screen-2xl space-y-4 pb-6">
                <PageHeader
                    title={t(videoOnly ? "creator.templates" : "creator.toolbox")}
                    actions={
                        <div className="flex gap-3">
                            <Link to={canvasToolLaunchPath("director")}>{t("creator.director")}</Link>
                            <Link to={canvasToolLaunchPath("world")}>{t("creator.world")}</Link>
                        </div>
                    }
                />
                <div className="flex flex-wrap items-center gap-3">
                    {groups.map((g) => (
                        <Button key={g.id} type={group === g.id ? "primary" : "default"} aria-pressed={group === g.id} onClick={() => edit({ group: g.id, category: "" })}>
                            {g.label} {rows.filter((t) => toolGroup(t.categoryId) === g.id).length}
                        </Button>
                    ))}
                    {!videoOnly && (
                        <Select
                            aria-label={t("creator.allMedia")}
                            value={params.get("kind") || ""}
                            onChange={(value) => edit({ kind: value, category: "" })}
                            options={[
                                { value: "", label: t("creator.allMedia") },
                                { value: "image", label: t("creator.image") },
                                { value: "video", label: t("creator.video") },
                            ]}
                        />
                    )}
                    <Input.Search aria-label={t("creator.search")} className="!max-w-64" placeholder={t("creator.search")} allowClear value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                {categories.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {["", ...categories].map((c) => (
                            <Button key={c} aria-pressed={(category ?? "") === c} type={(category ?? "") === c ? "primary" : "text"} size="small" onClick={() => edit({ category: c })}>
                                {c ? workbenchCategoryLabel(c, t) : t("creator.all")}
                            </Button>
                        ))}
                    </div>
                )}
                {supported.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("creator.preset")}>
                        <span className="text-sm text-foreground/75">{t(directionKind === "image" ? "creator.imageStyle" : "creator.videoStyle")}</span>
                        {supported.map((d) => (
                            <Button key={d} size="small" aria-pressed={d === activeDirection} type={d === activeDirection ? "primary" : "text"} onClick={() => edit({ [directionKind + "Style"]: d })}>
                                {t("creator." + (d === "standard" && directionKind === "image" ? "fidelity" : d))}
                            </Button>
                        ))}
                    </div>
                )}
                {result.isLoading ? (
                    <Spin />
                ) : result.error ? (
                    <Alert type="error" title={result.error.message} action={<Button onClick={() => void result.refetch()}>{t("common.retry")}</Button>} />
                ) : visible.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                        {visible.map((tool) => {
                            const direction = tool.kind === directionKind ? activeDirection : (params.get(tool.kind + "Style") ?? "");
                            return <CatalogCard key={tool.id + direction} tool={tool} direction={direction} preview={preview === tool.id} onPreview={() => setPreview(tool.id)} />;
                        })}
                    </div>
                ) : (
                    <EmptyState description={t("creator.noTools")} />
                )}
            </div>
        </WorkspacePage>
    );
}
