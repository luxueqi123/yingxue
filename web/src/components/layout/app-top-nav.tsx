import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { BannerAnnouncementsSlider } from "@/components/layout/banner-announcements-slider";
import { readWorkspaceSidebarCollapsed, writeWorkspaceSidebarCollapsed } from "@/components/layout/workspace-sidebar-state";
import { WorkspaceSidebarNav } from "@/components/layout/workspace-sidebar-nav";
import { WorkspaceTopBar } from "@/components/layout/workspace-top-bar";
import { WorkspaceBackground } from "@/components/layout/workspace-background";
import { WorkspaceTopBarExtensionProvider } from "@/components/layout/workspace-top-bar-extension";
import { WorkspaceWalletHost } from "@/components/layout/workspace-wallet-host";
import { useWorkspaceDocumentTitle } from "@/hooks/use-workspace-document-title";
import { WorkspaceStorageLimitNotice } from "@/components/layout/workspace-storage-limit-notice";
import { FloatingAssistantMascot } from "@/components/layout/floating-assistant-mascot";
import { cn } from "@/lib/utils";
import { isSpatialWorkbenchPath, workspacePagePath } from "@/lib/workspace-routes";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { useUserStore } from "@/stores/use-user-store";
import { installNotificationAudioUnlock } from "@/services/notification-sound";

const ModelSetupGuide = lazy(() => import("./model-setup-guide").then((module) => ({ default: module.ModelSetupGuide })));
const GenerationSuccessNotifier = lazy(() => import("./generation-success-notifier").then((module) => ({ default: module.GenerationSuccessNotifier })));
const WorkspaceCommandPalette = lazy(() => import("./workspace-command-palette").then((module) => ({ default: module.WorkspaceCommandPalette })));

export function AppWorkspaceShell({ children }: { children: ReactNode }) {
    const { t } = useInterfaceTranslation();
    const location = useLocation();
    const { pathname, search } = location;
    const navigate = useNavigate();
    const [mobileSidebarExpanded, setMobileSidebarExpanded] = useState(false);
    const sidebarRef = useRef<HTMLElement>(null);
    const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(readWorkspaceSidebarCollapsed);
    const [mobileViewport, setMobileViewport] = useState(() => window.innerWidth < 1024);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const signedIn = useUserStore((state) => Boolean(state.user));
    useEffect(() => installNotificationAudioUnlock(), []);
    useWorkspaceDocumentTitle();

    const pagePath = workspacePagePath(pathname);
    const dramaStudio = pagePath !== "/projects/new" && /^\/projects\/[^/]+(?:\/e\/[^/]+)?$/.test(pagePath);
    const params = new URLSearchParams(search);
    const episodeCut = dramaStudio && pagePath.includes("/e/") && params.get("tab") === "final" && !["cast", "inbox", "settings"].includes(params.get("view") ?? "");
    const hideChrome = pathname.startsWith("/admin") || /^\/canvas\/[^/]+/.test(pagePath) || dramaStudio;
    const showGlobalTopBar = !hideChrome;
    const spatialWorkbench = isSpatialWorkbenchPath(pathname);
    const creationWorkspace = pagePath === "/create";
    const ltvHome = pathname === "/" || pathname === "/home";
    const studioAurora = !hideChrome && !spatialWorkbench && !creationWorkspace && !ltvHome && !pathname.startsWith("/login") && !pathname.startsWith("/register");
    const teamWorkspace = pathname.startsWith("/teams/");
    const effectiveSidebarCollapsed = !mobileViewport && desktopSidebarCollapsed;
    const mobileDrawerOpen = mobileViewport && mobileSidebarExpanded && !hideChrome;

    useEffect(() => {
        const viewport = window.matchMedia("(max-width: 1023px)");
        const update = () => setMobileViewport(viewport.matches);
        update();
        viewport.addEventListener("change", update);
        return () => viewport.removeEventListener("change", update);
    }, []);
    useEffect(() => {
        setMobileSidebarExpanded(false);
    }, [pathname, search, mobileViewport]);

    useEffect(() => {
        if (!mobileDrawerOpen) return;
        const trigger = document.querySelector<HTMLButtonElement>(".app-workspace-mobile-menu");
        const sidebar = sidebarRef.current;
        sidebar?.querySelector<HTMLElement>(".app-workspace-brand-toggle, button, a[href]")?.focus({ preventScroll: true });
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            setMobileSidebarExpanded(false);
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => {
            window.removeEventListener("keydown", closeOnEscape);
            if (sidebar?.contains(document.activeElement) || document.activeElement === document.body) trigger?.focus({ preventScroll: true });
        };
    }, [mobileDrawerOpen]);

    const toggleSidebar = () => {
        if (mobileViewport) {
            setMobileSidebarExpanded((current) => !current);
            return;
        }
        setDesktopSidebarCollapsed((current) => {
            const next = !current;
            writeWorkspaceSidebarCollapsed(next);
            return next;
        });
    };

    const expandDesktopSidebar = () => {
        setDesktopSidebarCollapsed(false);
        writeWorkspaceSidebarCollapsed(false);
    };

    const collapseDesktopSidebar = () => {
        if (mobileViewport) {
            setMobileSidebarExpanded(false);
            return;
        }
        setDesktopSidebarCollapsed(true);
        writeWorkspaceSidebarCollapsed(true);
    };

    const handleNavClick = () => {
        if (mobileViewport) setMobileSidebarExpanded(false);
    };

    // ⌘K / Ctrl+K 全局呼出搜索面板。
    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            if (teamWorkspace) return;
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setPaletteOpen((open) => !open);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [teamWorkspace]);

    useEffect(() => {
        const handleWorkspaceNavigation = (rawEvent: Event) => {
            const event = rawEvent as CustomEvent<{ to?: string }>;
            if (!event.detail?.to) return;
            event.preventDefault();
            navigate(event.detail.to, { state: pathname === "/settings" ? location.state : { returnTo: pathname + location.search + location.hash, returnState: location.state } });
        };
        window.addEventListener("workspace:navigate", handleWorkspaceNavigation);
        return () => window.removeEventListener("workspace:navigate", handleWorkspaceNavigation);
    }, [navigate, location, pathname]);

    return (
        <>
            <WorkspaceTopBarExtensionProvider onOpenPalette={() => setPaletteOpen(true)}>
                <div
                    className={cn(
                        "app-workspace-shell flex h-dvh min-h-0 w-full flex-col overflow-hidden",
                        effectiveSidebarCollapsed && "is-sidebar-collapsed",
                        ltvHome && "is-ltv-home",
                        spatialWorkbench && "is-spatial",
                        creationWorkspace && "is-creation-workspace",
                        studioAurora && "is-studio-aurora",
                    )}
                >
                    {mobileDrawerOpen ? <button type="button" tabIndex={-1} className="app-workspace-sidebar-scrim lg:hidden" aria-label={t("collapse")} onClick={() => setMobileSidebarExpanded(false)} /> : null}

                    {showGlobalTopBar ? <BannerAnnouncementsSlider /> : null}

                    <div className="app-workspace-main-row relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
                        {creationWorkspace || studioAurora ? (
                            <div className={cn("creation-aurora-backdrop", studioAurora && "is-studio")} aria-hidden="true">
                                <span className="creation-aurora-orb is-1" />
                                <span className="creation-aurora-orb is-2" />
                                <span className="creation-aurora-orb is-3" />
                                <span className="creation-aurora-orb is-4" />
                                <span className="creation-aurora-frost" />
                            </div>
                        ) : null}
                        <WorkspaceBackground visible={showGlobalTopBar} />
                        {!hideChrome ? (
                            <aside ref={sidebarRef} className={cn("app-workspace-sidebar flex h-full shrink-0 flex-col overflow-hidden", mobileDrawerOpen && "is-mobile-expanded", effectiveSidebarCollapsed && "is-collapsed")}>
                                <WorkspaceSidebarNav
                                    collapsed={effectiveSidebarCollapsed}
                                    onNavigate={handleNavClick}
                                    onOpenSearch={() => {
                                        setMobileSidebarExpanded(false);
                                        setPaletteOpen(true);
                                    }}
                                    onExpand={expandDesktopSidebar}
                                    onCollapse={collapseDesktopSidebar}
                                />
                            </aside>
                        ) : null}

                        <div inert={mobileDrawerOpen} className="app-workspace-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            {showGlobalTopBar ? <WorkspaceTopBar sidebarOpen={mobileViewport ? mobileSidebarExpanded : !effectiveSidebarCollapsed} onToggleSidebar={toggleSidebar} /> : null}
                            {signedIn && !teamWorkspace && pathname !== "/projects/new" && !pathname.startsWith("/dramas/") ? (
                                <Suspense fallback={null}>
                                    <ModelSetupGuide
                                        compact={showGlobalTopBar && (mobileViewport || !creationWorkspace)}
                                        hidden={episodeCut || pathname === "/login" || pathname === "/register" || pathname.startsWith("/admin") || pathname.startsWith("/teams")}
                                    />
                                </Suspense>
                            ) : null}
                            <div className={cn("relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden", showGlobalTopBar && "workspace-route-content")}>{children}</div>
                        </div>
                    </div>

                    {paletteOpen && !teamWorkspace ? (
                        <Suspense fallback={null}>
                            <WorkspaceCommandPalette open onClose={() => setPaletteOpen(false)} />
                        </Suspense>
                    ) : null}
                </div>
            </WorkspaceTopBarExtensionProvider>
            <WorkspaceWalletHost />
            <WorkspaceStorageLimitNotice />
            {!hideChrome && !teamWorkspace && !signedIn ? <FloatingAssistantMascot /> : null}
            {signedIn && (
                <Suspense fallback={null}>
                    <GenerationSuccessNotifier />
                </Suspense>
            )}
        </>
    );
}
