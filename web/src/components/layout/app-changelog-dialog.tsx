import { motion, useReducedMotion } from "motion/react";
import { ScrollText } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "antd";
import { useTranslation } from "react-i18next";

import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useAppearancePreferencesStore } from "@/stores/use-appearance-preferences-store";
import { useUserStore } from "@/stores/use-user-store";
import { updateAnnouncementVersion } from "@/lib/update-announcement";
import { UpdateAnnouncementContent } from "./update-announcement-content";
import { CreatorCommunityCard } from "./creator-community-card";
import type { InterfaceMessageKey } from "@/lib/interface-locale";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

const versions = __APP_CHANGELOG__.split(/^## /m).slice(1).map((section) => {
    const newline = section.indexOf("\n");
    return { heading: section.slice(0, newline).trim(), markdown: section.slice(newline + 1) };
});

export function AppChangelogDialog({ open, onClose, sidebar }: { open: boolean; onClose: () => void; sidebar?: "expanded" | "collapsed" }) {
    const reducedMotion = useReducedMotion();
    const { t } = useInterfaceTranslation();
    const { t: translate } = useTranslation();
    const owner = useUserStore((state) => state.user?.id || "guest");
    const updates = useAppearanceStore((state) => state.appearance.updates);
    const readVersion = useAppearancePreferencesStore((state) => state.byUser[owner]?.readChangelogVersion);
    const savePreferences = useAppearancePreferencesStore((state) => state.update);
    const custom = Boolean(updates?.enabled);
    const version = updateAnnouncementVersion(updates, __APP_VERSION__);

    return (
        <AppModal
            rootClassName={sidebar ? `app-spatial-modal app-changelog-modal app-changelog-sidebar is-${sidebar}` : "app-spatial-modal app-changelog-modal"}
            title={
                <div className="app-changelog-heading">
                    {!sidebar && <span className="app-changelog-heading-icon"><ScrollText className="size-4" /></span>}
                    <div className="app-changelog-heading-copy">
                        <div className="app-changelog-heading-title">{t((custom ? "layoutExtrasUi.releaseAnnouncements" : "layoutExtrasUi.changelog") as InterfaceMessageKey)}</div>
                        {!sidebar && <div className="app-changelog-heading-description">{t((custom ? "layoutExtrasUi.releaseAnnouncementsDescription" : "layoutExtrasUi.changelogDescription") as InterfaceMessageKey)}</div>}
                    </div>
                    <span className="app-changelog-current-version">{t("account.layout.changelog.currentVersion", { version })}</span>
                </div>
            }
            open={open}
            width={sidebar ? 412 : 820}
            footer={
                <Button disabled={readVersion === version} onClick={() => savePreferences(owner, { readChangelogVersion: version })}>
                    {translate("creator.changelogMarkRead")}
                </Button>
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
            <div className="app-changelog-scroll thin-scrollbar">
                <CreatorCommunityCard />
                {custom && updates ? (
                    <UpdateAnnouncementContent value={updates} />
                ) : (
                    versions.map(({ heading, markdown }, index) => (
                        <details open={index === 0} key={heading} className="border-b border-border last:border-b-0">
                            <summary className="app-changelog-section-heading cursor-pointer select-none">
                                {heading === "Unreleased" ? t("account.layout.changelog.unreleased") : heading}
                            </summary>
                            <ReactMarkdown
                                components={{
                                    ul: ({ children }) => <ul className="app-changelog-list">{children}</ul>,
                                    li: ({ children }) => <li>{children}</li>,
                                    p: ({ children }) => <p className="app-changelog-paragraph">{children}</p>,
                                    code: ({ children }) => <code className="app-changelog-code">{children}</code>,
                                }}
                            >
                                {markdown}
                            </ReactMarkdown>
                        </details>
                    ))
                )}
            </div>
        </AppModal>
    );
}
