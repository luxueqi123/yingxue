import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Select, Spin } from "antd";
import { ChevronLeft } from "lucide-react";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { getCreatorClips, getCreatorTools } from "@/services/api/workbench";
import { useUserStore } from "@/stores/use-user-store";
import { creatorTemplatePath, creatorWorkbenchPath, relatedVideoTemplates } from "./creator-template-links";

const TemplateComposer = lazy(() => import("./image-workbench-page").then((module) => ({ default: module.WorkbenchPage })));

export default function CreatorTemplateDetail() {
    const { templateId = "" } = useParams();
    const { t, i18n } = useTranslation();
    const canCompose = useUserStore((state) => state.user?.status === "active" && state.features.videoWorkbenchEnabled);
    const location = useLocation();
    const [params, setParams] = useSearchParams();
    const listSearch = typeof location.state?.listSearch === "string" ? location.state.listSearch : "";
    const listPath = listSearch ? `/video-templates?${listSearch}` : "/video-templates";
    const catalog = useQuery({ queryKey: ["creator-tool-catalog", true], queryFn: ({ signal }) => getCreatorTools(signal, true), staleTime: 60_000 });
    const tool = catalog.data?.tools.find((item) => item.id === templateId && item.kind === "video" && item.videoUrl && item.presets.length);
    const hasLibrary = !!tool?.clipCount;
    const library = useQuery({ queryKey: ["creator-template-clips", templateId], queryFn: ({ signal }) => getCreatorClips(templateId, signal), enabled: hasLibrary, staleTime: 300_000 });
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
        <WorkspacePage>
            <div className="mx-auto max-w-6xl space-y-5 pb-8">
                <Link to={listPath} replace className="inline-flex items-center gap-1 text-sm text-foreground/75 hover:text-foreground">
                    <ChevronLeft size={16} aria-hidden />
                    {t("creator.templates")}
                </Link>
                {catalog.isLoading ? (
                    <Spin />
                ) : catalog.error ? (
                    <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
                ) : !tool ? (
                    <Alert type="warning" title={t("creator.templateUnavailable")} />
                ) : (
                    <>
                        <h1 className="text-2xl font-semibold tracking-tight">{guide?.title || tool.name}</h1>
                        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.9fr)]">
                            <div className="min-w-0 space-y-3">
                                {hasLibrary && library.isLoading ? (
                                    <Spin />
                                ) : hasLibrary && library.error ? (
                                    <Alert type="error" title={library.error.message} action={<Button onClick={() => void library.refetch()}>{t("common.retry")}</Button>} />
                                ) : video ? (
                                    <video key={video} className="block h-auto max-h-[68vh] w-full rounded-xl bg-black object-contain" controls autoPlay muted playsInline preload="metadata" poster={selected?.coverUrl || tool.coverUrl} src={video} />
                                ) : (
                                    <Alert type="warning" title={t("creator.clipUnavailable")} action={requestedClip && (clips.length > 0 || !hasLibrary) ? <Button onClick={() => changeSelection("clip", "")}>{t("creator.play")}</Button> : undefined} />
                                )}
                                {clips.length > 0 && (
                                    <div role="group" aria-label={t("creator.clips")} className="flex gap-3 overflow-x-auto py-1">
                                        {clips.map((clip) => (
                                            <button
                                                key={clip.id}
                                                type="button"
                                                aria-pressed={clip.id === selected?.id}
                                                onClick={() => changeSelection("clip", clip.id)}
                                                className={`w-28 shrink-0 overflow-hidden rounded-lg border-2 bg-surface text-start focus-visible:outline-2 sm:w-36 ${clip.id === selected?.id ? "border-primary" : "border-border hover:border-foreground/50"}`}
                                            >
                                                <span className="relative block aspect-video overflow-hidden bg-black">
                                                    {clip.coverUrl && <img alt="" src={clip.coverUrl} loading="lazy" className="size-full object-cover" />}
                                                    {clip.durationMs > 0 && <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-xs text-white">{duration.format(clip.durationMs / 1000)}</span>}
                                                </span>
                                                <span className="block truncate px-2 py-1.5 text-sm" title={clip.name}>
                                                    {clip.name}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <aside className="flex flex-col items-start gap-4 self-start rounded-xl border border-border bg-surface p-4">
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
                                            className="inline-flex items-center rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
                                            to={creatorWorkbenchPath(tool, preset?.id, selected?.id)}
                                            state={{ returnTo: location.pathname + location.search, returnState: location.state }}
                                        >
                                            {t("creator.remix")} →
                                        </Link>
                                    ))}
                            </aside>
                        </div>
                        {guide?.sections?.length ? (
                            <section className="divide-y divide-border rounded-xl border border-border bg-surface px-5">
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
                        {recommendations.length > 0 && (
                            <section className="space-y-3">
                                <h2 className="text-lg font-semibold">{t("creator.relatedTemplates")}</h2>
                                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                                    {recommendations.map((related) => (
                                        <Link key={related.id} to={creatorTemplatePath(related.id)} state={{ listSearch }} className="overflow-hidden rounded-lg border border-border bg-surface">
                                            {related.coverUrl && <img className="aspect-video w-full object-cover" loading="lazy" alt="" src={related.coverUrl} />}
                                            <span className="block p-2 text-sm font-medium">{related.name}</span>
                                        </Link>
                                    ))}
                                </div>
                            </section>
                        )}
                    </>
                )}
            </div>
        </WorkspacePage>
    );
}
