import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Input, Select, Spin } from "antd";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { getCreatorClips, getCreatorTools, getVideoTemplateRankings, type CreatorTool } from "@/services/api/workbench";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { workbenchCategoryLabel } from "./workbench-catalog";
import { creatorTemplatePath, creatorWorkbenchPath } from "./creator-template-links";

const drama = ["drama-character", "drama-scene", "storyboard", "short-video", "enhancement", "people", "scene"];
const shop = ["product", "ecommerce"];
function toolGroup(category: string) {
    return drama.includes(category) ? "drama" : shop.includes(category) ? "shop" : "more";
}

const nativeDirections = { image: ["standard", "composition", "detail"], video: ["standard", "emotion", "continuity"] } as const;

function CatalogCard({ tool, direction, preview, onPreview, listSearch }: { tool: CreatorTool; direction: string; preview: boolean; onPreview: () => void; listSearch?: string }) {
    const { t } = useTranslation();
    const [presetId, setPresetId] = useState("");
    const [clipId, setClipId] = useState("");
    const [hoverPreview, setHoverPreview] = useState(false);
    const library = useQuery({ queryKey: ["creator-template-clips", tool.id], queryFn: ({ signal }) => getCreatorClips(tool.id, signal), enabled: preview && !!tool.clipCount, staleTime: 300_000 });
    const clip = library.data?.clips.find((entry) => entry.id === clipId) ?? library.data?.clips[0];
    const width = clip?.width || tool.width;
    const height = clip?.height || tool.height;
    const mediaStyle = { aspectRatio: width && height ? `${width}/${height}` : "3/2", maxHeight: "min(60vh, 28rem)" };
    const preset = tool.presets.find((p) => p.id === presetId) ?? tool.presets.find((p) => p.direction === direction) ?? tool.presets[0];
    const detailPath = creatorTemplatePath(tool.id, preset?.id);
    const mediaCover = (
        <>
            {tool.coverUrl && <img loading="lazy" alt="" src={tool.coverUrl} className="absolute inset-0 size-full object-contain" />}
            {hoverPreview && tool.previewUrl && <video aria-hidden="true" muted autoPlay loop playsInline src={tool.previewUrl} className="absolute inset-0 size-full object-contain" />}
            <span className="relative rounded-full bg-black/70 px-4 py-2">{t("creator.play")}</span>
        </>
    );
    const coverProps = {
        "aria-label": `${t("creator.play")} · ${tool.name}`,
        onPointerEnter: (event: React.PointerEvent) => setHoverPreview(event.pointerType === "mouse" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches),
        onPointerLeave: () => setHoverPreview(false),
        className: "relative grid w-full place-items-center bg-black text-white",
        style: mediaStyle,
    };
    return (
        <article className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface">
            {tool.videoUrl && listSearch !== undefined ? (
                <Link to={detailPath} state={{ listSearch }} {...coverProps}>
                    {mediaCover}
                </Link>
            ) : tool.videoUrl && preview ? (
                <video key={clip?.videoUrl ?? tool.videoUrl} autoPlay controls playsInline preload="metadata" className="w-full bg-black object-contain" style={mediaStyle} poster={clip?.coverUrl ?? tool.coverUrl} src={clip?.videoUrl ?? tool.videoUrl} />
            ) : tool.videoUrl ? (
                <button type="button" onClick={onPreview} {...coverProps}>
                    {mediaCover}
                </button>
            ) : tool.coverUrl ? (
                <img loading="lazy" alt="" src={tool.coverUrl} className="aspect-[3/2] w-full object-contain" />
            ) : null}
            <div className="flex flex-1 flex-col gap-3 p-4">
                <h2 className="font-semibold">
                    {listSearch !== undefined ? (
                        <Link to={detailPath} state={{ listSearch }}>
                            {tool.name}
                        </Link>
                    ) : (
                        tool.name
                    )}
                </h2>
                {tool.subtitle && <p className="text-sm text-foreground/75">{tool.subtitle}</p>}
                {preview && library.error && <Alert type="error" title={library.error.message} action={<Button onClick={() => void library.refetch()}>{t("common.retry")}</Button>} />}
                {preview && library.data && (
                    <Select aria-label={t("creator.clips")} value={clip?.id} onChange={setClipId} options={library.data.clips.map((entry) => ({ value: entry.id, label: entry.name + " · " + Math.round(entry.durationMs / 1000) + "s" }))} />
                )}
                {tool.author && (
                    <span className="text-sm text-foreground/65">
                        {t("creator.source")} ·{" "}
                        {library.data?.originUrl ? (
                            <a href={library.data.originUrl} rel="noreferrer" target="_blank">
                                {tool.author}
                            </a>
                        ) : (
                            tool.author
                        )}
                        {preview && library.data?.sound && (
                            <>
                                {" "}
                                ·{" "}
                                {library.data.soundUrl ? (
                                    <a href={library.data.soundUrl} rel="noreferrer" target="_blank">
                                        {library.data.sound}
                                    </a>
                                ) : (
                                    library.data.sound
                                )}
                            </>
                        )}
                    </span>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2">
                    {tool.presets.length > 1 && <Select aria-label={`${tool.name} · ${t("creator.preset")}`} size="small" value={preset?.id} onChange={setPresetId} options={tool.presets.map((p) => ({ value: p.id, label: p.name }))} />}
                    {!(preview && !!tool.clipCount && !clip) && <Link to={creatorWorkbenchPath(tool, preset?.id, clip?.id)}>{tool.kind === "video" && tool.videoUrl ? t("creator.remix") : t("creator.use")} →</Link>}
                </div>
            </div>
        </article>
    );
}

export default function CreatorCatalog({ videoOnly = false }: { videoOnly?: boolean }) {
    const { t } = useTranslation();
    const result = useQuery({ queryKey: ["creator-tool-catalog", videoOnly], queryFn: ({ signal }) => getCreatorTools(signal, videoOnly), staleTime: 60_000 });
    const [params, setParams] = useSearchParams();
    const [preview, setPreview] = useState("");
    const query = params.get("q") ?? "";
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
    const chartParam = params.get("chart");
    const chart = videoOnly && (chartParam === "hot" || chartParam === "new") ? chartParam : undefined;
    const fetchRankings = videoOnly && rows.some((tool) => tool.sourceSlug && !tool.ranks);
    const needsRankings = !!chart && fetchRankings;
    const rankings = useQuery({ queryKey: ["video-template-rankings"], queryFn: ({ signal }) => getVideoTemplateRankings(signal), enabled: fetchRankings, staleTime: 600_000, retry: false });
    const positions = new Map((chart && needsRankings ? rankings.data?.[chart] : [])?.map((slug, index) => [slug, index + 1]));
    const rank = (tool: CreatorTool) => (chart ? (needsRankings ? positions.get(tool.sourceSlug ?? "") : tool.ranks?.[chart]) : undefined);
    const rankedRows = chart ? rows.filter((tool) => rank(tool) !== undefined).sort((a, b) => rank(a)! - rank(b)!) : rows;
    const groups = [
        { id: "drama", label: t("creator.drama") },
        { id: "shop", label: t("creator.shop") },
        { id: "more", label: t("creator.more") },
    ].filter((g) => rows.some((t) => toolGroup(t.categoryId) === g.id));
    const group = groups.find((g) => g.id === params.get("group"))?.id ?? groups[0]?.id;
    const kinds = videoOnly ? rankedRows : rows.filter((t) => toolGroup(t.categoryId) === group);
    const items = kinds.filter((t) => videoOnly || !params.get("kind") || t.kind === params.get("kind"));
    const categories = Array.from(new Set(items.flatMap((t) => (videoOnly ? (t.categories ?? []) : [t.categoryId]))));
    const category = categories.find((c) => c === params.get("category"));
    const term = query.trim().toLocaleLowerCase();
    const visible = items.filter((t) => (!category || (videoOnly ? t.categories?.includes(category) : t.categoryId === category)) && (!term || [t.name, t.subtitle, ...t.presets.map((p) => p.name)].join(" ").toLocaleLowerCase().includes(term)));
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
                    {videoOnly &&
                        (["", "hot", "new"] as const).map((value) => (
                            <Button key={value} aria-pressed={(chart ?? "") === value} type={(chart ?? "") === value ? "primary" : "default"} onClick={() => edit({ chart: value, category: "" })}>
                                {t(value === "hot" ? "creator.hotChart" : value === "new" ? "creator.newChart" : "creator.all")}
                            </Button>
                        ))}
                    {!videoOnly &&
                        groups.map((g) => (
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
                    <Input.Search aria-label={t("creator.search")} className="!max-w-64" placeholder={t("creator.search")} allowClear value={query} onChange={(e) => edit({ q: e.target.value })} />
                </div>
                {categories.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {["", ...categories].map((c) => (
                            <Button key={c} aria-pressed={(category ?? "") === c} type={(category ?? "") === c ? "primary" : "text"} size="small" onClick={() => edit({ category: c })}>
                                {c ? (videoOnly ? t("creator." + c) : workbenchCategoryLabel(c, t)) : t("creator.all")}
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
                {needsRankings && rankings.isError ? (
                    <Alert type="error" title={t("creator.chartUnavailable")} action={<Button onClick={() => void rankings.refetch()}>{t("common.retry")}</Button>} />
                ) : result.isLoading || (needsRankings && rankings.isLoading) ? (
                    <Spin />
                ) : result.error ? (
                    <Alert type="error" title={result.error.message} action={<Button onClick={() => void result.refetch()}>{t("common.retry")}</Button>} />
                ) : visible.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                        {visible.map((tool) => {
                            const direction = tool.kind === directionKind ? activeDirection : (params.get(tool.kind + "Style") ?? "");
                            return <CatalogCard key={tool.id + direction} tool={tool} direction={direction} listSearch={videoOnly ? params.toString() : undefined} preview={preview === tool.id} onPreview={() => setPreview(tool.id)} />;
                        })}
                    </div>
                ) : (
                    <EmptyState description={t("creator.noTools")} />
                )}
            </div>
        </WorkspacePage>
    );
}
