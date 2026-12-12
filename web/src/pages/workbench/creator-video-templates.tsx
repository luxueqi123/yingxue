import { useQuery } from "@tanstack/react-query";
import { Alert, Button } from "antd";
import { ArrowLeft, ArrowRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { getVideoTemplateRankings } from "@/services/api/creator-catalog";
import { videoTemplateCatalogQuery } from "./creator-catalog-query";
import { creatorTemplatePath } from "./creator-template-links";
import { matchingTemplates, rankedTemplates, videoTemplateDirectory, type DirectoryTemplate } from "./creator-video-directory";
import { CreatorVideoTemplateModal, heatStageBadge } from "./creator-video-template-modal";
import "./creator-video-templates.css";

const TEMPLATE_FAQS = [
    ["AI 视频模板需要上传几张照片？", "大多数模板只需要 1 张清晰的正面人物、萌宠或目标场景照片即可生成同款短片。"],
    ["生成后原版视频的声音和节奏会保留吗？", "会保留原版视频的运镜节奏、动作动态和原声配乐，只把主体或场景替换成你的目标素材。"],
    ["生成失败会扣除积分吗？", "不会。如果任务生成失败或超时，系统会自动全额退还本次预扣积分，可在积分明细中随时查验。"],
    ["支持哪些模型与清晰度？", "支持 Seedance 2.5、Seedance 2.0、Kling 等主流视频生成模型，默认支持 720p 及以上高清导出。"],
] as const;

function TemplateTile({ item, rank, listSearch, eager, onPreview }: { item: DirectoryTemplate; rank?: number; listSearch: string; eager?: boolean; onPreview: (id: string) => void }) {
    const { t } = useTranslation();
    const [playing, setPlaying] = useState(false);
    const { tool, cover, preview, plays } = item;
    const start = () => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const title = item.title;
    const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
    const count = plays === undefined ? "" : t("creator.templateViews", { value: compact(plays) });
    const badge = heatStageBadge(item.heatStage);
    return (
        <Link
            className="vt-tile"
            to={creatorTemplatePath(tool.id)}
            state={{ listSearch }}
            aria-label={title}
            onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                onPreview(tool.id);
            }}
            onPointerEnter={(event) => {
                if (event.pointerType === "mouse") start();
            }}
            onPointerLeave={() => setPlaying(false)}
            onFocus={start}
            onBlur={() => setPlaying(false)}
        >
            {cover && (
                <img
                    alt=""
                    loading={eager ? "eager" : "lazy"}
                    src={cover}
                    onError={(event) => {
                        const image = event.currentTarget;
                        if (tool.coverUrl && image.getAttribute("src") !== tool.coverUrl) image.src = tool.coverUrl;
                    }}
                />
            )}
            {playing && preview && <video key={preview} autoPlay loop muted playsInline aria-hidden src={preview} onError={() => setPlaying(false)} />}
            {badge && <span className={badge.hot ? "vt-rising is-hot" : "vt-rising"}>{badge.label}</span>}
            <span className="vt-tile-caption">
                {rank && (
                    <span className="vt-rank" aria-hidden>
                        {rank}
                    </span>
                )}
                <span className="vt-tile-text">
                    <strong>{title}</strong>
                    {count && (
                        <small>
                            {count}
                            {!rank && !!item.likes && <> · {t("creator.templateLikes", { value: compact(item.likes) })}</>}
                        </small>
                    )}
                </span>
            </span>
        </Link>
    );
}

function RankingRail({ items, overall, listSearch, onPreview }: { items: DirectoryTemplate[]; overall: boolean; listSearch: string; onPreview: (id: string) => void }) {
    const { t } = useTranslation();
    const title = t("creator.weeklyTemplateChart");
    const rail = useRef<HTMLDivElement>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    useEffect(() => {
        const node = rail.current;
        if (!node) return;
        function update() {
            if (node) setEdges({ left: node.scrollLeft > 2, right: node.scrollLeft + node.clientWidth < node.scrollWidth - 2 });
        }
        const observer = new ResizeObserver(update);
        observer.observe(node);
        node.addEventListener("scroll", update, { passive: true });
        update();
        return () => {
            observer.disconnect();
            node.removeEventListener("scroll", update);
        };
    }, [items.length]);
    function scroll(direction: number) {
        const node = rail.current;
        if (node) node.scrollBy({ left: direction * node.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
    return (
        <section className="vt-section" aria-label={title}>
            <div className="vt-section-heading">
                <h2>{title}</h2>
                <div className="vt-rail-nav">
                    <span>
                        {overall ? t("creator.overallTemplateChart") + " · " : ""}
                        {t("creator.templateSortViews")}
                    </span>
                    {edges.left && (
                        <button type="button" aria-label={t("creator.prevTemplates")} onClick={() => scroll(-1)}>
                            <ArrowLeft size={16} />
                        </button>
                    )}
                    {edges.right && (
                        <button type="button" aria-label={t("creator.nextTemplates")} onClick={() => scroll(1)}>
                            <ArrowRight size={16} />
                        </button>
                    )}
                </div>
            </div>
            <div ref={rail} className="vt-rail">
                {items.map((item, index) => (
                    <TemplateTile key={item.tool.id} item={item} rank={item.ranks.hot} eager={index < 6} listSearch={listSearch} onPreview={onPreview} />
                ))}
            </div>
        </section>
    );
}

export default function CreatorVideoTemplates() {
    const { t } = useTranslation();
    const [params, setParams] = useSearchParams();
    const catalog = useQuery(videoTemplateCatalogQuery);
    const published = catalog.data?.tools;
    const needsLiveRanks = useMemo(() => published?.some((tool) => tool.sourceSlug && (!tool.ranks || tool.plays === undefined || !tool.hotPeriod)) ?? false, [published]);
    const rankings = useQuery({ queryKey: ["public-video-template-rankings"], queryFn: ({ signal }) => getVideoTemplateRankings(signal), enabled: needsLiveRanks, staleTime: 600_000, retry: false });
    const live = needsLiveRanks ? rankings.data : undefined;
    const rows = useMemo(() => videoTemplateDirectory(published ?? [], live), [published, live]);
    const popular = useMemo(() => rankedTemplates(rows, "hot").slice(0, 7), [rows]);
    const period = live?.hotPeriod ?? popular[0]?.tool.hotPeriod;
    const chart = params.get("chart");
    const category = params.get("category") ?? "";
    const query = params.get("q") ?? "";
    const label = (key: string) => t("creator." + key, { defaultValue: key });
    const range = params.get("period") ?? "";
    const showRail = !query && !category && !range && !chart;
    const selectedRows = useMemo(() => {
        const leadIds = new Set(showRail ? popular.map((item) => item.tool.id) : []);
        return rows.filter((item) => !leadIds.has(item.tool.id)).sort((a, b) => {
            if (chart === "new") {
                const rank = (a.ranks.new ?? Infinity) - (b.ranks.new ?? Infinity);
                if (rank) return rank;
                return (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0);
            }
            return (b.plays ?? -1) - (a.plays ?? -1);
        });
    }, [chart, popular, rows, showRail]);
    const categories = useMemo(() => [...new Set(rows.flatMap(({ tool }) => tool.categories ?? []))], [rows]);
    const filtered = matchingTemplates(selectedRows, category, query, label, range);
    const activeTemplateId = params.get("template") ?? "";
    const activeTemplate = activeTemplateId ? (rows.find((row) => row.tool.id === activeTemplateId) ?? null) : null;
    const listSearch = params.toString();
    function change(key: string, value: string) {
        const next = new URLSearchParams(params);
        if (value) next.set(key, value);
        else next.delete(key);
        setParams(next, { replace: true });
    }
    return (
        <WorkspacePage fluid className="vt-page">
            <header className="vt-hero">
                <span className="vt-eyebrow">模板</span>
                <h1>{t("creator.templates")}</h1>
                <p>{t("creator.templateIntro")}</p>
                <label className="vt-search">
                    <Search size={18} aria-hidden />
                    <input aria-label={t("creator.templateSearch")} placeholder={t("creator.templateSearch")} value={query} onChange={(e) => change("q", e.target.value)} />
                    {query && (
                        <button type="button" aria-label={t("common.clear")} onClick={() => change("q", "")}>
                            <X size={16} />
                        </button>
                    )}
                </label>
            </header>
            <div className="vt-body">
                {catalog.isError && <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />}
                {showRail && popular.length > 0 && <RankingRail items={popular} overall={period === "all"} listSearch={listSearch} onPreview={(id) => change("template", id)} />}
                {needsLiveRanks && rankings.isError && <Alert type="warning" title={t("creator.chartUnavailable")} action={<Button onClick={() => void rankings.refetch()}>{t("common.retry")}</Button>} />}
                <section className="vt-section">
                    <h2 className="sr-only">{t("creator.templateLibrary")}</h2>
                    {categories.length > 0 && (
                        <div className="vt-filters vt-categories" role="group" aria-label={t("creator.templateCategories")}>
                            {["", ...categories].map((key) => (
                                <button key={key} type="button" aria-pressed={category === key} onClick={() => change("category", key)}>
                                    {key ? label(key) : t("creator.all")}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="vt-directory-controls">
                        <label>
                            {t("creator.templateTimeRange")}
                            <select value={range} onChange={(event) => change("period", event.target.value)}>
                                {[
                                    ["", "all"],
                                    ["today", "templateToday"],
                                    ["week", "templateWeek"],
                                    ["month", "templateMonth"],
                                ].map(([value, key]) => (
                                    <option key={key} value={value}>
                                        {t("creator." + key)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {t("creator.templateSort")}
                            <select value={chart ?? ""} onChange={(event) => change("chart", event.target.value)}>
                                {[
                                    ["", "templateRecommended"],
                                    ["new", "newChart"],
                                    ["hot", "templateMostViewed"],
                                ].map(([value, key]) => (
                                    <option key={key} value={value}>
                                        {t("creator." + key)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div className="vt-grid" aria-busy={catalog.isPending}>
                        {filtered.map((item) => (
                            <TemplateTile key={item.tool.id} item={item} listSearch={listSearch} onPreview={(id) => change("template", id)} />
                        ))}
                    </div>
                    {catalog.isPending && (
                        <p role="status" className="vt-catalog-status">
                            {t("account.layout.state.loading")}
                        </p>
                    )}
                    {catalog.isSuccess && !filtered.length && !(showRail && popular.length) && !(chart && needsLiveRanks && rankings.isPending) && (
                        <p role="status" className="vt-catalog-status">
                            {t("creator.noMatchingTemplates")}
                        </p>
                    )}
                </section>
                <section className="vt-detail-guide vt-faq-section" aria-label={t("creator.faq")}>
                    <h2>{t("creator.faq")}</h2>
                    {TEMPLATE_FAQS.map(([question, answer]) => (
                        <details key={question} className="py-3">
                            <summary className="cursor-pointer font-medium">{question}</summary>
                            <p className="mt-2 text-sm leading-6">{answer}</p>
                        </details>
                    ))}
                </section>
            </div>
            <CreatorVideoTemplateModal item={activeTemplate} allItems={rows} listSearch={listSearch} onSelect={(id) => change("template", id)} onClose={() => change("template", "")} />
        </WorkspacePage>
    );
}
