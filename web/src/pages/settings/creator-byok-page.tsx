import { lazy, Suspense, useState } from "react";
import { Link, Navigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { useUserStore } from "@/stores/use-user-store";
import SettingsPage from "./index";
import "./creator-byok-page.css";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

export default function CreatorByokPage() {
    const available = useUserStore((state) => state.features.customChannelsEnabled);
    if (!available) return <Navigate to="/settings?section=models" replace />;
    return <SettingsPage defaultSection="channels" standaloneChannels channelHelp={<ByokHelp />} />;
}

function ByokHelp() {
    const { t } = useTranslation();
    const feedback = useUserFeedbackEnabled();
    const [contact, setContact] = useState(false);
    return (
        <section className="creator-byok-help">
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
