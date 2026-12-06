import { useQuery } from "@tanstack/react-query";
import { Alert, Button } from "antd";
import { ArrowLeft, ArrowRight, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { getVideoTemplateRankings } from "@/services/api/creator-catalog";
import { videoTemplateCatalogQuery } from "./creator-catalog-query";
import { creatorTemplatePath } from "./creator-template-links";
import { matchingTemplates, rankedTemplates, videoTemplateDirectory, type DirectoryTemplate } from "./creator-video-directory";
import "./creator-video-templates.css";

function TemplateTile({ item, rank, listSearch, eager }: { item: DirectoryTemplate; rank?: number; listSearch: string; eager?: boolean }) {
    const { t } = useTranslation();
    const [playing, setPlaying] = useState(false);
    const { tool, cover, preview, plays } = item;
    const start = () => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const title = item.title;
    const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
    const count = plays === undefined ? "" : t("creator.templateViews", { value: compact(plays) });
    return (
        <Link
            className="vt-tile"
            to={creatorTemplatePath(tool.id)}
            state={{ listSearch }}
            aria-label={title}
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
            {!rank && item.heatStage === "rising" && <span className="vt-rising">{t("creator.risingTemplates")}</span>}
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

function RankingRail({ items, overall, listSearch }: { items: DirectoryTemplate[]; overall: boolean; listSearch: string }) {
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
                    <TemplateTile key={item.tool.id} item={item} rank={item.ranks.hot} eager={index < 6} listSearch={listSearch} />
                ))}
            </div>
        </section>
    );
}

export default function CreatorVideoTemplates() {
    const { t } = useTranslation();
    const [params, setParams] = useSearchParams();
    const catalog = useQuery(videoTemplateCatalogQuery);
    const published = catalog.data?.tools ?? [];
    const needsLiveRanks = published.some((tool) => tool.sourceSlug && (!tool.ranks || tool.plays === undefined || !tool.hotPeriod));
    const rankings = useQuery({ queryKey: ["public-video-template-rankings"], queryFn: ({ signal }) => getVideoTemplateRankings(signal), enabled: needsLiveRanks, staleTime: 600_000, retry: false });
    const live = needsLiveRanks ? rankings.data : undefined;
    const rows = videoTemplateDirectory(published, live);
    const popular = rankedTemplates(rows, "hot").slice(0, 7);
    const period = live?.hotPeriod ?? popular[0]?.tool.hotPeriod;
    const chart = params.get("chart");
    const category = params.get("category") ?? "";
    const query = params.get("q") ?? "";
    const label = (key: string) => t("creator." + key, { defaultValue: key });
    const range = params.get("period") ?? "";
    const showRail = !query && !category && !range && !chart;
    const leadIds = new Set(showRail ? popular.map((item) => item.tool.id) : []);
    const selectedRows = rows
        .filter((item) => !leadIds.has(item.tool.id))
        .sort((a, b) => {
            if (chart === "new") {
                const rank = (a.ranks.new ?? Infinity) - (b.ranks.new ?? Infinity);
                if (rank) return rank;
                return (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0);
            }
            return (b.plays ?? -1) - (a.plays ?? -1);
        });
    const categories = [...new Set(rows.flatMap(({ tool }) => tool.categories ?? []))];
    const filtered = matchingTemplates(selectedRows, category, query, label, range);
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
                {showRail && popular.length > 0 && <RankingRail items={popular} overall={period === "all"} listSearch={listSearch} />}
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
                            <TemplateTile key={item.tool.id} item={item} listSearch={listSearch} />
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
            </div>
        </WorkspacePage>
    );
}
