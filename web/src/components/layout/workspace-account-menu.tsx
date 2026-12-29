import Popover from "antd/es/popover";
import { Switch } from "@/components/ui/base/switch";
import { CircleUserRound, Moon, Sun } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { AuthLoginLink } from "@/components/auth/auth-login-link";
import { AppChangelogButton } from "@/components/layout/app-changelog-modal";
import { WorkspaceAccountCard } from "./workspace-account-card";
import { UserAvatar } from "./user-avatar";
import { UserGroupAvatarRing } from "./user-group-badge";
import { openSpaceDirectory } from "./team-space-directory";
import { openWorkspaceWallet } from "@/lib/workspace-wallet";
import { useThemeStore } from "@/stores/use-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

const WorkspaceSidebarCheckin = lazy(() => import("./workspace-sidebar-checkin").then((module) => ({ default: module.WorkspaceSidebarCheckin })));

const WorkspaceSidebarStorageMeter = lazy(() => import("./workspace-sidebar-storage-meter").then((module) => ({ default: module.WorkspaceSidebarStorageMeter })));

export function WorkspaceAccountMenu({ showSpaceCredits = false }: { showSpaceCredits?: boolean }) {
    const { t } = useInterfaceTranslation();
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const user = useUserStore((state) => state.user);
    const hydrated = useUserStore((state) => state.hydrated);
    const [menuOpen, setMenuOpen] = useState(false);
    
    if (!hydrated) {
        return <span className="size-9 animate-pulse rounded-[var(--r-md)] bg-foreground/[.06]" aria-hidden />;
    }

    return user ? (
        <><Popover
            trigger="click"
            placement="bottomRight"
            arrow={false}
            rootClassName="workspace-account-popover"
            getPopupContainer={(trigger) => trigger.closest<HTMLElement>(".app-user-workspace") ?? document.body}
            open={menuOpen}
            onOpenChange={setMenuOpen}
            content={(
                <div className="workspace-topbar-account-menu">
                    <WorkspaceAccountCard
                        onNavigate={() => setMenuOpen(false)}
                        onWallet={() => { setMenuOpen(false); openWorkspaceWallet(); }}
                        onSpaceCredits={showSpaceCredits ? () => { setMenuOpen(false); openSpaceDirectory(); } : undefined}
                    />
                    <Suspense fallback={null}>
                        <div className="grid gap-2">
                            <WorkspaceSidebarCheckin collapsed={false} />
                            <WorkspaceSidebarStorageMeter collapsed={false} onOpen={() => setMenuOpen(false)} />
                        </div>
                    </Suspense>

                        <div className="workspace-topbar-account-section">
                            <AppChangelogButton
                                className="flex h-8 w-full items-center gap-2 rounded px-2 text-[var(--fs-label)] text-foreground/58 hover:bg-surface-hover hover:text-foreground [&_svg]:size-3.5"
                                showLabel
                                showVersion
                                versionClassName="ml-auto text-[var(--fs-micro)] tabular-nums text-foreground/32"
                            />
                        </div>

                        <div className="workspace-topbar-account-theme">
                            {theme === "dark" ? <Moon className="size-3.5 text-foreground/45" /> : <Sun className="size-3.5 text-foreground/45" />}
                            <span className="ml-2 flex-1 text-xs text-foreground/65">{t("shell.darkMode")}</span>
                            <Switch size="sm" checked={theme === "dark"} onChange={(checked) => setTheme(checked ? "dark" : "light")} aria-label={t("shell.darkMode")} />
                        </div>
                    </div>
                )}
            >
                <button type="button" className="app-workspace-topbar-icon-button app-workspace-account-trigger" aria-label={t("shell.accountMenu")} title={user.displayName || user.username}>
                    <UserGroupAvatarRing>
                        <UserAvatar user={user} className="size-6 [&>img]:rounded-full" />
                    </UserGroupAvatarRing>
                </button>
            </Popover>
        </>
    ) : (
        <AuthLoginLink className="inline-flex items-center gap-2 px-2 text-xs text-foreground/55" aria-label={t("shell.login")} title={t("shell.login")}>
            <CircleUserRound className="size-5" />
            <span className="hidden sm:inline">{t("shell.guestShort")}</span>
        </AuthLoginLink>
    );
}
