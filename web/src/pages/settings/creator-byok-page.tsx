import { lazy, Suspense, useState } from "react";
import { Link, Navigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { useUserStore } from "@/stores/use-user-store";
import SettingsPage from "./index";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

export default function CreatorByokPage() {
    const available = useUserStore((state) => state.features.customChannelsEnabled);
    if (!available) return <Navigate to="/settings?section=models" replace />;
    return <SettingsPage defaultSection="channels" channelIntro={<ByokSetup />} />;
}

function ByokSetup() {
    const { t } = useTranslation();
    const feedback = useUserFeedbackEnabled();
    const [contact, setContact] = useState(false);
    const setup = [
        ["settings.sections.channels.label", "creator.byokConnectStep"],
        ["account.settings.channels.fetch", "creator.byokFetchStep"],
        ["settings.sections.models.label", "account.settings.modelsDescription"],
    ] as const;
    return (
        <section className="mb-5 grid gap-4">
            <header className="space-y-2">
                <h1 className="text-2xl font-semibold">{t("creator.byok")}</h1>
                <p className="text-muted-foreground">{t("account.settings.channels.connectionDescription")}</p>
            </header>
            <ol className="grid gap-3 lg:grid-cols-3">
                {setup.map(([label, body], index) => (
                    <li key={label} className="space-y-2 rounded-xl border border-border bg-surface p-4">
                        <h2 className="font-semibold">
                            <span aria-hidden className="mr-2 text-primary">
                                {index + 1}.
                            </span>
                            {t(label)}
                        </h2>
                        <p className="text-sm leading-relaxed text-muted-foreground">{t(body)}</p>
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p>{t("creator.homeModelBilling")}</p>
                <Link to="/pricing?audience=home" className="font-medium underline underline-offset-4">
                    {t("creator.pricing")}
                </Link>
                {feedback && (
                    <button type="button" className="rounded-lg border border-border px-3 py-2 hover:bg-surface-hover" onClick={() => setContact(true)}>
                        {t("creator.channelRequest")}
                    </button>
                )}
            </div>
            {contact && (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={t("creator.channelRequest")} onClose={() => setContact(false)} />
                </Suspense>
            )}
        </section>
    );
}
