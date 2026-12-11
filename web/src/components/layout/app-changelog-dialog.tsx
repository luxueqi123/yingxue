import { motion, useReducedMotion } from "motion/react";
import { ScrollText } from "lucide-react";
import { App, Button } from "antd";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useAppearancePreferencesStore } from "@/stores/use-appearance-preferences-store";
import { useUserStore } from "@/stores/use-user-store";
import { updateAnnouncementVersion } from "@/lib/update-announcement";
import { UpdateAnnouncementContent } from "./update-announcement-content";
import { AppChangelogHistory } from "./app-changelog-history";
import type { InterfaceMessageKey } from "@/lib/interface-locale";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

export function AppChangelogDialog({ open, onClose, sidebar }: { open: boolean; onClose: () => void; sidebar?: "expanded" | "collapsed" }) {
    const reducedMotion = useReducedMotion();
    const { message } = App.useApp();
    const { t } = useInterfaceTranslation();
    const { t: translate } = useTranslation();
    const owner = useUserStore((state) => state.user?.id || "guest");
    const updates = useAppearanceStore((state) => state.appearance.updates);
    const readVersion = useAppearancePreferencesStore((state) => state.byUser[owner]?.readChangelogVersion);
    const savePreferences = useAppearancePreferencesStore((state) => state.update);
    const custom = Boolean(updates?.enabled);
    const version = updateAnnouncementVersion(updates, __APP_VERSION__);
    const [vote, setVote] = useState<string>("");
    const [feedbackOpen, setFeedbackOpen] = useState(false);

    return (
        <>
            <AppModal
                rootClassName={sidebar ? `app-spatial-modal app-changelog-modal app-changelog-sidebar is-${sidebar}` : "app-spatial-modal app-changelog-modal"}
                title={
                    <div className="app-changelog-heading">
                        {!sidebar && (
                            <span className="app-changelog-heading-icon">
                                <ScrollText className="size-4" />
                            </span>
                        )}
                        <div className="app-changelog-heading-copy">
                            <div className="app-changelog-heading-title">{t((custom ? "layoutExtrasUi.releaseAnnouncements" : "layoutExtrasUi.changelog") as InterfaceMessageKey)}</div>
                            {!sidebar && <div className="app-changelog-heading-description">{t((custom ? "layoutExtrasUi.releaseAnnouncementsDescription" : "layoutExtrasUi.changelogDescription") as InterfaceMessageKey)}</div>}
                        </div>
                        {!sidebar && <span className="app-changelog-current-version">{t("account.layout.changelog.currentVersion", { version })}</span>}
                        <Link to="/changelog" className="app-changelog-archive-link" onClick={onClose}>
                            {translate("creator.changelogAll")} ↗
                        </Link>
                    </div>
                }
                open={open}
                width={sidebar ? 428 : 820}
                footer={
                    <div className="app-changelog-footer-stack">
                        <div className="app-changelog-feedback-bar">
                            <span>这次更新有帮助吗？</span>
                            <div className="app-changelog-feedback-actions">
                                {(["有用", "一般", "不太好"] as const).map((choice) => (
                                    <button
                                        key={choice}
                                        type="button"
                                        aria-pressed={vote === choice}
                                        onClick={() => {
                                            setVote(choice);
                                            message.success("感谢反馈，我们会持续优化产品体验");
                                        }}
                                    >
                                        {choice}
                                    </button>
                                ))}
                                <button type="button" onClick={() => setFeedbackOpen(true)}>
                                    说说想法
                                </button>
                            </div>
                        </div>
                        <div className="flex justify-end">
                            <Button disabled={readVersion === version} onClick={() => savePreferences(owner, { readChangelogVersion: version })}>
                                {translate("creator.changelogMarkRead")}
                            </Button>
                        </div>
                    </div>
                }
                centered={!sidebar}
                mask={!sidebar}
                maskClosable
                onCancel={onClose}
                modalRender={(node) => (
                    <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.975 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: aceternityMotion.duration.panel, ease: aceternityMotion.easing.enter }}>
                        {node}
                    </motion.div>
                )}
            >
                <div className="app-changelog-scroll thin-scrollbar">{custom && updates ? <UpdateAnnouncementContent value={updates} /> : <AppChangelogHistory compact />}</div>
            </AppModal>
            {feedbackOpen && (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={`更新日志反馈 (${version})`} onClose={() => setFeedbackOpen(false)} />
                </Suspense>
            )}
        </>
    );
}
