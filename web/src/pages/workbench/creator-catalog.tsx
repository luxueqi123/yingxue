import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Spin } from "antd";
import { ArrowRight, ArrowUp, Clapperboard, Image as ImageIcon, ImagePlus, Search, ShoppingBag, Type, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { currentLocale } from "@/i18n";
import type { CreatorTool } from "@/services/api/workbench";
import { contentToolboxCatalogQuery } from "./creator-catalog-query";
import { toolboxLabel, toolboxTitle } from "./toolbox-labels";
import "./content-toolbox.css";

const groups = [
    { id: "drama", icon: Clapperboard, categories: ["drama-character", "drama-scene", "storyboard", "short-video", "enhancement", "people", "scene"] },
    { id: "ecommerce", icon: ShoppingBag, categories: ["product", "ecommerce"] },
];
const directions = { image: ["standard", "composition", "detail"], video: ["standard", "emotion", "continuity"] };

export default function CreatorCatalog() {
    const { t } = useTranslation();
    const locale = currentLocale();
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const shell = useRef<HTMLDivElement>(null);
    const [compact, setCompact] = useState(false);
    const result = useQuery(contentToolboxCatalogQuery);
    const tools = result.data?.tools ?? [];
    const extraCategories = [...new Set(tools.map((tool) => tool.categoryId))].filter((id) => !groups.some((group) => group.categories.includes(id)));
    const availableGroups = extraCategories.length ? [...groups, { id: "more", icon: ImagePlus, categories: extraCategories }] : groups;
    const selectedGroup = params.get("group");
    const group = availableGroups.find((entry) => entry.id === (selectedGroup === "shop" ? "ecommerce" : selectedGroup)) ?? availableGroups[0];
    const rawKind = params.get("kind");
    const kind = rawKind === "image" || rawKind === "video" ? rawKind : "";
    const category = group.categories.find((key) => key === params.get("category")) ?? "";
    const query = params.get("q") ?? "";
    const term = query.trim().toLocaleLowerCase();
    const legacyKind = kind || "image";
    const legacyStyle = directions[legacyKind].indexOf(params.get(legacyKind + "Style") ?? "");
    const selectedStyle = params.get("preset") ?? String(Math.max(0, legacyStyle));
    const style = selectedStyle === "1" || selectedStyle === "2" ? Number(selectedStyle) : 0;
    const inGroup = tools.filter((tool) => group.categories.includes(tool.categoryId));
    const visible = inGroup.filter(
        (tool) => (!kind || kind === tool.kind) && (!category || category === tool.categoryId) && (!term || [tool.name, toolboxTitle(tool.name, locale), tool.subtitle, ...tool.presets.map((p) => p.name)].join(" ").toLocaleLowerCase().includes(term)),
    );
    const sections = group.categories.map((id) => ({ id, tools: visible.filter((tool) => tool.categoryId === id) })).filter((section) => section.tools.length > 0);
    const scrollArea = () => shell.current?.closest("main");
    useEffect(() => {
        const area = shell.current?.closest("main");
        if (!area) return;
        const update = () => setCompact(area.scrollTop > 180);
        update();
        area.addEventListener("scroll", update, { passive: true });
        return () => area.removeEventListener("scroll", update);
    }, []);
    const edit = (fields: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [key, value] of Object.entries(fields)) {
            if (value) next.set(key, value);
            else next.delete(key);
        }
        setParams(next, { replace: true, preventScrollReset: true });
        scrollArea()?.scrollTo({ top: 0 });
    };
    function renderCard(tool: CreatorTool, eager: boolean) {
        const name = toolboxTitle(tool.name, locale);
        const KindIcon = tool.kind === "video" ? Video : ImageIcon;
        const preset = tool.presets.find((p) => p.direction === directions[tool.kind][style]) ?? tool.presets[style] ?? tool.presets[0];
        const target = new URLSearchParams({ mode: "new", kind: tool.kind, tool: tool.id });
        if (preset) target.set("preset", preset.id);
        return (
            <article key={tool.id} className="ctb-card">
                <Link to={`/canvas?${target}`} state={{ returnTo: location.pathname + location.search }} className="ctb-card-hit" aria-label={`${t("creator.use")} · ${name}`}>
                    <span className="ctb-cover">
                        {tool.coverUrl && <img alt="" src={tool.coverUrl} width={768} height={512} loading={eager ? "eager" : "lazy"} decoding="async" />}
                        <span className="ctb-kind">
                            <KindIcon aria-hidden />
                            {t("creator." + tool.kind)}
                        </span>
                        <span className="ctb-use" aria-hidden>
                            {t("creator.use")}
                            <ArrowRight />
                        </span>
                    </span>
                    <span className="ctb-body">
                        <span className="ctb-title" title={name}>
                            {name}
                        </span>
                        {tool.subtitle && locale.startsWith("zh") && (
                            <span className="ctb-desc" title={tool.subtitle}>
                                {tool.subtitle}
                            </span>
                        )}
                        <span className="ctb-meta">
                            {tool.requiresReference ? <ImagePlus aria-hidden /> : <Type aria-hidden />}
                            {toolboxLabel(tool.requiresReference ? "reference" : "text", locale)}
                        </span>
                    </span>
                </Link>
            </article>
        );
    }
    return (
        <WorkspacePage fluid className="content-toolbox-page">
            <div className="ctb-shell" ref={shell}>
                <header className="ctb-header">
                    <div className="ctb-heading">
                        <h1>{t("creator.toolbox")}</h1>
                        <p>挑一个工具，进入画布即可开始创作。无需登录即可浏览和试用。</p>
                    </div>
                    <label className="ctb-search">
                        <Search aria-hidden />
                        <input type="search" value={query} placeholder={toolboxLabel("search", locale)} aria-label={toolboxLabel("search", locale)} onChange={(event) => edit({ q: event.target.value })} />
                        {query && (
                            <button type="button" aria-label={toolboxLabel("clear", locale)} onClick={() => edit({ q: "" })}>
                                <X aria-hidden />
                            </button>
                        )}
                    </label>
                </header>
                <div className="ctb-toolbar" data-compact={compact}>
                    <div className="ctb-toolbar-row">
                        <div className="ctb-groups" role="group" aria-label={t("creator.toolbox")}>
                            {availableGroups.map((entry) => (
                                <button type="button" key={entry.id} aria-pressed={entry.id === group.id} className={entry.id === group.id ? "is-active" : ""} onClick={() => edit({ group: entry.id, category: "" })}>
                                    <entry.icon aria-hidden />
                                    {t("creator." + (entry.id === "ecommerce" ? "shop" : entry.id))}
                                    <em>{tools.filter((tool) => entry.categories.includes(tool.categoryId)).length}</em>
                                </button>
                            ))}
                        </div>
                        <div className="ctb-options">
                            <div className="ctb-segment" role="group" aria-label={t("creator.allMedia")}>
                                {(["", "image", "video"] as const).map((value) => (
                                    <button type="button" key={value} aria-pressed={kind === value} className={kind === value ? "is-active" : ""} onClick={() => edit({ kind: value })}>
                                        {value === "image" ? <ImageIcon aria-hidden /> : value === "video" ? <Video aria-hidden /> : null}
                                        {t("creator." + (value || "all"))}
                                    </button>
                                ))}
                            </div>
                            <div className="ctb-segment ctb-preset" role="group" aria-label={toolboxLabel("style", locale)}>
                                <span>{toolboxLabel("style", locale)}</span>
                                {["fidelity", "composition", "detail"].map((v, i) => (
                                    <button type="button" key={v} aria-pressed={style === i} className={style === i ? "is-active" : ""} onClick={() => edit({ preset: String(i) })}>
                                        {t("creator." + v)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="ctb-chips" role="group" aria-label={t("creator." + (group.id === "ecommerce" ? "shop" : group.id))}>
                        {["", ...group.categories.filter((id) => inGroup.some((tool) => tool.categoryId === id))].map((id) => {
                            const count = id ? inGroup.filter((tool) => tool.categoryId === id && (!kind || kind === tool.kind)).length : inGroup.filter((tool) => !kind || kind === tool.kind).length;
                            return (
                                <button type="button" key={id} aria-pressed={id === category} className={id === category ? "is-active" : ""} onClick={() => edit({ category: id })}>
                                    {id ? toolboxLabel(id, locale) : t("creator.all")}
                                    <span className="ml-1 opacity-65">{count}</span>
                                </button>
                            );
                        })}
                        {result.isSuccess && (
                            <span className="ctb-count" role="status">
                                {toolboxLabel("count", locale).replace("{count}", visible.length.toLocaleString(locale))}
                            </span>
                        )}
                    </div>
                </div>
                {result.isLoading ? (
                    <Spin />
                ) : result.error ? (
                    <Alert type="error" title={result.error.message} action={<Button onClick={() => void result.refetch()}>{t("common.retry")}</Button>} />
                ) : sections.length ? (
                    sections.map((section, index) => (
                        <section key={section.id} className="ctb-section">
                            <h2 className={category ? "ctb-visually-hidden" : ""}>
                                {toolboxLabel(section.id, locale)}
                                <span>{section.tools.length}</span>
                            </h2>
                            <div className="ctb-grid">{section.tools.map((tool, i) => renderCard(tool, !index && i < 8))}</div>
                        </section>
                    ))
                ) : (
                    <div className="ctb-empty">
                        <Search />
                        <h2>{t("creator.noTools")}</h2>
                        <button type="button" onClick={() => edit({ q: "", category: "", kind: "" })}>
                            {t("account.layout.list.reset")}
                        </button>
                    </div>
                )}
            </div>
            {compact && (
                <button className="ctb-top" aria-label={t("homeBackToTop")} onClick={() => scrollArea()?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>
                    <ArrowUp />
                </button>
            )}
        </WorkspacePage>
    );
}
