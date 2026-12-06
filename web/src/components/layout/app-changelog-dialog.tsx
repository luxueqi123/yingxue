import { motion, useReducedMotion } from "motion/react";
import { ScrollText } from "lucide-react";
import { Button } from "antd";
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
                    {!sidebar && <span className="app-changelog-current-version">{t("account.layout.changelog.currentVersion", { version })}</span>}
                    <Link to="/changelog" className="app-changelog-archive-link" onClick={onClose}>{translate("creator.changelogAll")} ↗</Link>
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
                {custom && updates ? (
                    <UpdateAnnouncementContent value={updates} />
                ) : (
                    <AppChangelogHistory compact />
                )}
            </div>
        </AppModal>
    );
}
