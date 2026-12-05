import { useQuery } from "@tanstack/react-query";
import { Film, Image } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getModelCatalog } from "@/services/api/logical-models";
import { useUserStore } from "@/stores/use-user-store";

export function usePublishedModelCatalog(enabled = true) {
    const userId = useUserStore((state) => state.user?.id);
    return useQuery({ queryKey: ["pricing-model-catalog", userId || "guest"], queryFn: getModelCatalog, enabled, staleTime: 60_000 });
}

export function PublishedMediaModels() {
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

    const models = (catalog.data.channels ?? []).flatMap((channel) => channel.models.filter((model) => model.available));
    const groups = [
        { capability: "video", icon: Film },
        { capability: "image", icon: Image },
    ] as const;
    const rows = groups
        .map(({ capability, icon }) => ({
            capability,
            icon,
            names: [...new Set(models.filter((model) => model.capability === capability).map((model) => model.displayName || model.modelKey))],
        }))
        .filter(({ names }) => names.length > 0);

    if (!rows.length) return <p>{t("creator.noModels")}</p>;
    return (
        <div className="grid gap-3">
            {rows.map(({ capability, icon: Icon, names }) => (
                <div key={capability} className="flex items-start gap-3 rounded-[var(--r-lg)] border border-border bg-surface px-4 py-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--r-md)] bg-muted text-primary">
                        <Icon aria-hidden size={16} />
                    </span>
                    <ul aria-label={t(capability === "video" ? "creator.video" : "creator.image")} className="flex flex-wrap gap-2">
                        {names.map((name) => (
                            <li key={name} className="rounded-full border border-border bg-muted px-3 py-1 text-sm">
                                {name}
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </div>
    );
}
