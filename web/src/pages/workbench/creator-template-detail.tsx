import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Select, Spin } from "antd";
import { ChevronLeft } from "lucide-react";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { authPageURL } from "@/lib/auth-entry";
import { getCreatorClips } from "@/services/api/creator-catalog";
import { useUserStore } from "@/stores/use-user-store";
import { creatorTemplatePath, creatorWorkbenchPath, relatedVideoTemplates } from "./creator-template-links";
import { videoTemplateCatalogQuery } from "./creator-catalog-query";
import "./creator-video-templates.css";

const TemplateComposer = lazy(() => import("./image-workbench-page").then((module) => ({ default: module.WorkbenchPage })));

export default function CreatorTemplateDetail() {
    const { templateId = "" } = useParams();
    const { t, i18n } = useTranslation();
    const signedIn = useUserStore((state) => !!state.user);
    const canCompose = useUserStore((state) => state.hydrated && state.user?.status === "active" && state.features.videoWorkbenchEnabled);
    const location = useLocation();
    const [params, setParams] = useSearchParams();
    const listSearch = typeof location.state?.listSearch === "string" ? location.state.listSearch : "";
    const listPath = listSearch ? `/video-templates?${listSearch}` : "/video-templates";
    const catalog = useQuery(videoTemplateCatalogQuery);
    const tool = catalog.data?.tools.find((item) => item.id === templateId && item.kind === "video" && item.videoUrl && item.presets.length);
    const hasLibrary = !!tool?.clipCount;
    const library = useQuery({ queryKey: ["public-video-template-clips", templateId], queryFn: ({ signal }) => getCreatorClips(templateId, signal), enabled: hasLibrary, staleTime: 300_000 });
    const clips = library.data?.clips ?? [];
    const requestedClip = params.get("clip");
    const selected = requestedClip ? clips.find((item) => item.id === requestedClip) : clips[0];
    const preset = tool?.presets.find((item) => item.id === params.get("preset")) ?? tool?.presets[0];
    const changeSelection = (key: string, value: string) => {
        const next = new URLSearchParams(params);
        if (value) next.set(key, value);
        else next.delete(key);
        setParams(next, { replace: true, state: location.state });
    };
    const recommendations = tool ? relatedVideoTemplates(tool, catalog.data?.tools ?? []) : [];
    const video = selected?.videoUrl || (!hasLibrary && !requestedClip ? tool?.videoUrl : undefined);
    const duration = new Intl.NumberFormat(i18n.language, { style: "unit", unit: "second", unitDisplay: "narrow", maximumFractionDigits: 1 });
    const guides = library.data?.guides;
    const guide = guides?.[i18n.language] ?? Object.entries(guides ?? {}).find(([lang]) => lang.split("-")[0] === i18n.language.split("-")[0])?.[1] ?? guides?.["en-US"];

    return (
        <WorkspacePage className="vt-page" fluid>
            <div className="vt-body vt-detail-shell">
                <Link to={listPath} replace className="vt-detail-back">
                    <ChevronLeft size={16} aria-hidden />
                    {t("creator.templates")}
                </Link>
                {catalog.isPending ? (
                    <p role="status" className="vt-catalog-status">
                        {t("account.layout.state.loading")}
                    </p>
                ) : !catalog.data && catalog.error ? (
                    <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
                ) : !tool ? (
                    <Alert type="warning" title={t("creator.templateUnavailable")} />
                ) : (
                    <>
                        <div className="vt-detail-stage">
                            <div className="vt-detail-player">
                                {hasLibrary && library.isLoading ? (
                                    <Spin />
                                ) : hasLibrary && library.error ? (
                                    <Alert type="error" title={library.error.message} action={<Button onClick={() => void library.refetch()}>{t("common.retry")}</Button>} />
                                ) : video ? (
                                    <video key={video} className="vt-detail-video" controls autoPlay muted playsInline preload="metadata" poster={selected?.coverUrl || tool.coverUrl} src={video} />
                                ) : (
                                    <Alert type="warning" title={t("creator.clipUnavailable")} action={requestedClip && (clips.length > 0 || !hasLibrary) ? <Button onClick={() => changeSelection("clip", "")}>{t("creator.play")}</Button> : undefined} />
                                )}
                                {clips.length > 0 && (
                                    <div role="group" aria-label={t("creator.clips")} className="flex gap-3 overflow-x-auto py-1">
                                        {clips.map((clip) => (
                                            <button key={clip.id} type="button" aria-pressed={clip.id === selected?.id} onClick={() => changeSelection("clip", clip.id)} className="vt-detail-clip" title={clip.name}>
                                                <span className="relative block aspect-[9/16] overflow-hidden">
                                                    {clip.coverUrl && <img alt="" src={clip.coverUrl} loading="lazy" className="size-full object-cover" />}
                                                    {clip.durationMs > 0 && <span className="absolute inset-x-0 bottom-0 bg-black/60 px-0.5 text-center text-[10px] text-white">{duration.format(clip.durationMs / 1000)}</span>}
                                                </span>
                                                <span className="sr-only">{clip.name}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <aside className="vt-detail-make">
                                <h1>{guide?.title || tool.name}</h1>
                                {guide?.summary && <p className="text-sm leading-6">{guide.summary}</p>}
                                {!guide?.summary && !tool.author && tool.subtitle && <p className="text-sm">{tool.subtitle}</p>}
                                {tool.author && (
                                    <p className="text-sm text-foreground/75">
                                        {t("creator.source")} ·{" "}
                                        {library.data?.originUrl ? (
                                            <a href={library.data.originUrl} target="_blank" rel="noreferrer">
                                                {tool.author}
                                            </a>
                                        ) : (
                                            tool.author
                                        )}
                                    </p>
                                )}
                                {library.data?.sound && (
                                    <span className="text-sm text-foreground/75">
                                        {library.data.soundUrl ? (
                                            <a href={library.data.soundUrl} target="_blank" rel="noreferrer">
                                                {library.data.sound}
                                            </a>
                                        ) : (
                                            library.data.sound
                                        )}
                                    </span>
                                )}
                                {!canCompose && tool.presets.length > 1 && <Select aria-label={t("creator.preset")} value={preset?.id} options={tool.presets.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => changeSelection("preset", id)} />}
                                {video &&
                                    (canCompose ? (
                                        <Suspense fallback={<Spin size="small" />}>
                                            <TemplateComposer key={tool.id} kind="video" inlineTemplate={{ id: tool.id, clip: selected?.id, preset: preset?.id }} />
                                        </Suspense>
                                    ) : (
                                        <Link
                                            className="vt-detail-remix"
                                            to={signedIn ? creatorWorkbenchPath(tool, preset?.id, selected?.id) : authPageURL("login", creatorTemplatePath(tool.id, preset?.id, selected?.id))}
                                            state={{ returnTo: location.pathname + location.search, returnState: location.state }}
                                        >
                                            {t("creator.remix")} →
                                        </Link>
                                    ))}
                            </aside>
                            {recommendations.length > 0 && (
                                <section className="vt-detail-related" aria-label={t("creator.relatedTemplates")}>
                                    <h2>{t("creator.relatedTemplates")}</h2>
                                    <div className="vt-detail-related-grid">
                                        {recommendations.map((related) => (
                                            <Link key={related.id} to={creatorTemplatePath(related.id)} state={{ listSearch }} className="vt-tile">
                                                {related.coverUrl && <img loading="lazy" decoding="async" alt="" src={related.coverUrl} />}
                                                <span className="vt-tile-caption">{related.name}</span>
                                            </Link>
                                        ))}
                                    </div>
                                </section>
                            )}
                        </div>
                        {guide?.sections?.length ? (
                            <section className="vt-detail-guide">
                                {guide.sections.map((section) => (
                                    <details key={section.question} className="py-3">
                                        <summary className="cursor-pointer font-medium">{section.question}</summary>
                                        <p className="mt-2 whitespace-pre-line text-sm leading-6">{section.answer}</p>
                                        {section.points?.length ? (
                                            <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-6">
                                                {section.points.map((point) => (
                                                    <li key={point}>{point}</li>
                                                ))}
                                            </ul>
                                        ) : null}
                                    </details>
                                ))}
                            </section>
                        ) : null}
                    </>
                )}
            </div>
        </WorkspacePage>
    );
}
