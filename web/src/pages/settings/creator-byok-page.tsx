import { lazy, Suspense, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { COMFYUI_PLUGIN_ID, RUNNINGHUB_PLUGIN_ID } from "@/lib/plugins/builtin/workflows";
import { usePluginStore } from "@/stores/use-plugin-store";
import { useUserStore } from "@/stores/use-user-store";
import { ChannelSettingsPane } from "./channel-settings-pane";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

export default function CreatorByokPage() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const available = useUserStore((s) => s.features.customChannelsEnabled);
    const workflow = usePluginStore((s) => s.runtimeStatuses[RUNNINGHUB_PLUGIN_ID] === "enabled");
    const comfy = usePluginStore((s) => s.runtimeStatuses[COMFYUI_PLUGIN_ID] === "enabled");
    const feedback = useUserFeedbackEnabled();
    const [contact, setContact] = useState(false);
    if (!available) return <Navigate to="/settings?section=models" replace />;
    return (
        <WorkspacePage>
            <div className="mx-auto max-w-5xl space-y-5 pb-8">
                <PageHeader
                    title={t("creator.byok")}
                    actions={
                        <Link to="/settings?section=models" className="rounded-lg border border-border px-3 py-2 hover:bg-surface-hover">
                            {t("settings.sections.models.label")}
                        </Link>
                    }
                />
                <details className="rounded-xl border border-border bg-surface p-4">
                    <summary className="cursor-pointer font-semibold">{t("creator.howToUse")}</summary>
                    <p className="mt-3">{t("account.settings.channels.connectionDescription")}</p>
                    <ol className="mt-3 list-decimal space-y-2 pl-5">
                        <li>{t("creator.byokConnectStep")}</li>
                        <li>{t("creator.byokFetchStep")}</li>
                        <li>
                            <Link to="/settings?section=models" className="font-medium underline underline-offset-4">
                                {t("account.layout.modelGuide.open")}
                            </Link>
                        </li>
                    </ol>
                </details>
                <ChannelSettingsPane
                    onOpenModels={() => navigate("/settings?section=models")}
                    onOpenRunningHub={workflow ? () => navigate("/settings?section=runninghub") : undefined}
                    onOpenComfyUI={comfy ? () => navigate("/settings?section=comfyui") : undefined}
                />
                {feedback && (
                    <button type="button" className="block rounded-lg border border-border px-3 py-2 hover:bg-surface-hover" onClick={() => setContact(true)}>
                        {t("creator.channelRequest")}
                    </button>
                )}
                {contact && (
                    <Suspense fallback={null}>
                        <FeedbackModal open initialSubject={t("creator.channelRequest")} onClose={() => setContact(false)} />
                    </Suspense>
                )}
            </div>
        </WorkspacePage>
    );
}
