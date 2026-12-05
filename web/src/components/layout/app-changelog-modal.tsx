import { ScrollText } from "lucide-react";
import { lazy, Suspense, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useAppearancePreferencesStore } from "@/stores/use-appearance-preferences-store";
import { useUserStore } from "@/stores/use-user-store";
import { updateAnnouncementVersion } from "@/lib/update-announcement";
import { refreshPublicAppearance } from "@/services/appearance-bootstrap";
import type { InterfaceMessageKey } from "@/lib/interface-locale";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

const AppChangelogDialog = lazy(() => import("@/components/layout/app-changelog-dialog").then((module) => ({ default: module.AppChangelogDialog })));

export const APP_VERSION = __APP_VERSION__;

type AppChangelogButtonProps = {
    className?: string;
    style?: CSSProperties;
    showVersion?: boolean;
    showLabel?: boolean;
    labelClassName?: string;
    versionClassName?: string;
    icon?: ReactNode;
    label?: ReactNode;
    sidebar?: "expanded" | "collapsed";
};

export function AppChangelogButton({ className, style, showVersion = false, showLabel = false, labelClassName, versionClassName, icon, label, sidebar }: AppChangelogButtonProps) {
    const [open, setOpen] = useState(false);
    const updates = useAppearanceStore((state) => state.appearance.updates);
    const owner = useUserStore((state) => state.user?.id || "guest");
    const readVersion = useAppearancePreferencesStore((state) => state.byUser[owner]?.readChangelogVersion);
    const version = updateAnnouncementVersion(updates, APP_VERSION);
    const { t } = useInterfaceTranslation();
    const { t: translate } = useTranslation();
    const title = t((updates?.enabled ? "layoutExtrasUi.releaseAnnouncements" : "layoutExtrasUi.changelog") as InterfaceMessageKey);

    return (
        <>
            <button
                type="button"
                className={className}
                style={style}
                onClick={() => {
                    if (!open) void refreshPublicAppearance();
                    setOpen(!open);
                }}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={t("account.layout.changelog.view", { title })}
                aria-description={readVersion !== version ? translate("creator.changelogUnread") : undefined}
                title={title}
            >
                <span className="relative shrink-0">
                    {icon ?? <ScrollText className="size-4" />}
                    {readVersion !== version && <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-primary" aria-hidden />}
                </span>
                {showLabel ? <span className={`whitespace-nowrap ${labelClassName || ""}`}>{label ?? title}</span> : null}
                {showVersion ? (
                    <span className={`${versionClassName || ""} min-w-0 truncate`} title={version}>
                        {version}
                    </span>
                ) : null}
            </button>
            {open ? (
                <Suspense fallback={null}>
                    <AppChangelogDialog open sidebar={sidebar} onClose={() => setOpen(false)} />
                </Suspense>
            ) : null}
        </>
    );
}
