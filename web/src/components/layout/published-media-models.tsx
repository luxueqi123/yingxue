import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Film, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { publishedMediaSeries } from "@/lib/published-media-series";
import { modelCatalogQuery } from "@/lib/model-catalog-query";
import { useUserStore } from "@/stores/use-user-store";
import { useModelCatalogStore } from "@/stores/use-model-catalog-store";
import "./published-media-models.css";

export function usePublishedModelCatalog(enabled = true) {
    const userId = useUserStore((state) => state.user?.id);
    const catalog = useQuery({ ...modelCatalogQuery(userId), enabled });
    useEffect(() => {
        if (!enabled || !catalog.isSuccess || useModelCatalogStore.getState().status !== "error") return;
        // 成功重试后用同一份目录恢复工作区，避免模型选择器仍停留在失败状态。
        void import("@/lib/user-session")
            .then(({ refreshSystemChannels }) => {
                if (useUserStore.getState().user?.id === userId && useModelCatalogStore.getState().status === "error") {
                    return refreshSystemChannels({ reuseFresh: true });
                }
            })
            .catch(() => {
                /* 同步失败由模型选择器保留错误与重试入口。 */
            });
    }, [catalog.dataUpdatedAt, catalog.isSuccess, enabled, userId]);
    return catalog;
}

export function PublishedMediaModels({ pricing = false }: { pricing?: boolean }) {
    const { t } = useTranslation();
    const catalog = usePublishedModelCatalog();

    if (catalog.isPending) return <p role="status">{t("creator.modelQuoteLoading")}</p>;
    if (catalog.isError) {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-muted-foreground">
                <span>{catalog.error.message}</span>
                <button type="button" className="font-medium underline underline-offset-4" onClick={() => void catalog.refetch()}>
                    {t("common.retry")}
                </button>
            </div>
        );
    }

    const models = (catalog.data.channels ?? []).flatMap((channel) => channel.models);
    const groups = [
        { capability: "video", icon: Film },
        { capability: "image", icon: Sparkles },
    ] as const;
    const rows = groups
        .map(({ capability, icon }) => ({
            capability,
            icon,
            series: publishedMediaSeries(models, capability),
        }))
        .filter(({ series }) => series.length > 0);

    if (!rows.length) return <p>{t("creator.noModels")}</p>;
    if (pricing) {
        return (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.flatMap(({ capability, series }) =>
                    series.flatMap(({ name, versions }) =>
                        (versions.length ? versions.map((version) => `${name} ${version}`) : [name]).map((label) => (
                            <li key={label}>
                                <Link
                                    to={capability === "video" ? "/toolbox/video" : "/toolbox/image"}
                                    className="group flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-surface/40 px-4 py-3 text-sm text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground"
                                >
                                    <span className="truncate">{label}</span>
                                    <span className="shrink-0 text-xs">{t(capability === "video" ? "creator.video" : "creator.image")}</span>
                                </Link>
                            </li>
                        )),
                    ),
                )}
            </ul>
        );
    }
    return (
        <div className="published-media-models">
            {rows.map(({ capability, icon: Icon, series }) => (
                <div key={capability} className="published-media-model-group">
                    <span className="published-media-model-icon">
                        <Icon aria-hidden size={18} />
                    </span>
                    <ul aria-label={t(capability === "video" ? "creator.video" : "creator.image")} className="published-media-model-tags">
                        {series.map(({ name, versions }) => (
                            <li key={name}>
                                {name}
                                {versions.length > 0 ? " " + versions.join(" / ") : name === "Nano Banana" ? t("creator.aboutModelSeriesSuffix") : null}
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </div>
    );
}
