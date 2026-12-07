import { YingxueBrandLockup } from "@/components/brand/yingxue-brand-lockup";
import {
    Bell,
    BookOpen,
    BriefcaseBusiness,
    ChevronRight,
    Clapperboard,
    CodeXml,
    Gift,
    History as HistoryIcon,
    Image as ImageIcon,
    Images,
    KeyRound,
    LibraryBig,
    PanelLeftClose,
    PanelsTopLeft,
    PenTool,
    Plus,
    Settings2,
    ShoppingBag,
    Tickets,
    Users,
    Video,
    Wallet,
    X,
} from "lucide-react";
import { Popover, Tooltip } from "antd";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { Kbd } from "@/components/ui/base/kbd";
import { Switch } from "@/components/ui/base/switch";
import { useWorkspaceLogout } from "@/hooks/use-workspace-logout";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { authPageURL } from "@/lib/auth-entry";
import { cn } from "@/lib/utils";
import { preloadWorkspaceRoute } from "@/lib/workspace-route-modules";
import { useUserStore, type FeatureAvailability } from "@/stores/use-user-store";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useAppearancePreferencesStore } from "@/stores/use-appearance-preferences-store";
import { AppChangelogButton } from "./app-changelog-modal";
import { WorkspaceHelpMenu } from "./workspace-help-menu";
import { WorkspaceSidebarCheckin } from "./workspace-sidebar-checkin";
import { WorkspaceSidebarStorageMeter } from "./workspace-sidebar-storage-meter";
import { trackSiteTrafficAction } from "@/services/site-traffic";
import { TeamSpaceSwitcher } from "./team-space-switcher";
import { teamIdFromPath } from "@/lib/team-query-keys";

export type WorkspaceNavItem = {
    id: string;
    title: string;
    description?: string;
    icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
    to?: string;
    shortcut?: string;
    badge?: string | number;
    action?: "search" | "logout";
    children?: WorkspaceNavItem[];
};

type WorkspaceNavGroup = {
    heading?: string;
    items: WorkspaceNavItem[];
};

// 收起侧栏时只显示短名称。
const COLLAPSED_TITLE_KEYS: Record<string, string> = {
    home: "nav.collapsed.home",
    projects: "nav.collapsed.projects",
    canvas: "nav.collapsed.canvas",
    assets: "nav.collapsed.assets",
    skills: "nav.collapsed.skills",
    plugins: "nav.collapsed.plugins",
    tasks: "nav.collapsed.tasks",
};

function buildNav(features: FeatureAvailability, t: TFunction, canUseSkills: boolean, referralAvailable: boolean): WorkspaceNavGroup[] {
    return [
        {
            items: [
                { id: "home", title: t("nav.sidebar.home"), description: t("creator.navHomeHint"), icon: PenTool, to: "/" },
                { id: "assets", title: t("nav.sidebar.assets"), description: t("creator.navAssetsHint"), icon: Images, to: "/assets" },
                { id: "canvas", title: t("nav.sidebar.canvas"), description: t("creator.navCanvasHint"), icon: PanelsTopLeft, to: "/canvas" },
                ...(features.teamsEnabled ? [{ id: "teams", title: "公司与团队", icon: Users, to: "/teams" }] : []),
                ...(features.shortDramaEnabled ? [{ id: "projects", title: t("nav.sidebar.projects"), description: t("creator.navProjectsHint"), icon: Clapperboard, to: "/projects" }] : []),
                ...(features.ecommerceEnabled ? [{ id: "ecommerce", title: t("nav.sidebar.ecommerce"), description: t("creator.navProductHint"), icon: ShoppingBag, to: "/ecommerce" }] : []),
            ],
        },
        {
            heading: t("nav.sidebar.headingTools"),
            items: [
                ...(features.imageWorkbenchEnabled || features.videoWorkbenchEnabled ? [{ id: "toolbox", title: t("creator.toolbox"), description: t("creator.navToolboxHint"), icon: BriefcaseBusiness, to: "/toolbox" }] : []),
                ...(features.videoWorkbenchEnabled ? [{ id: "video-templates", title: t("creator.templates"), description: t("creator.navTemplatesHint"), icon: Clapperboard, to: "/video-templates" }] : []),
                ...(features.creditsEnabled ? [{ id: "pricing", title: t("creator.pricing"), description: t("creator.navPricingHint"), icon: Tickets, to: "/pricing" }] : []),
                { id: "mcp", title: "MCP / API", description: t("creator.navMcpHint"), icon: CodeXml, to: "/mcp" },
                ...(features.customChannelsEnabled ? [{ id: "api-keys", title: t("creator.byok"), description: t("creator.navModelsHint"), icon: KeyRound, to: "/settings?section=channels" }] : []),
                ...(features.imageWorkbenchEnabled ? [{ id: "toolbox-image", title: t("nav.sidebar.toolboxImage"), icon: ImageIcon, to: "/toolbox/image" }] : []),
                ...(features.videoWorkbenchEnabled ? [{ id: "toolbox-video", title: t("nav.sidebar.toolboxVideo"), icon: Video, to: "/toolbox/video" }] : []),
                ...(canUseSkills ? [{ id: "skills", title: t("nav.sidebar.skills"), description: t("creator.navSkillsHint"), icon: LibraryBig, to: "/skills" }] : []),
                ...(features.taskCenterEnabled ? [{ id: "tasks", title: t("nav.sidebar.history"), icon: HistoryIcon, to: "/tasks" }] : []),
                ...(referralAvailable ? [{ id: "referral", title: t("creator.inviteCredits"), description: t("creator.navReferralHint"), icon: Gift, to: "/referral" }] : []),
                { id: "blog", title: t("creator.journal"), description: t("creator.navBlogHint"), icon: BookOpen, to: "/blog" },
                { id: "about", title: t("creator.aboutUs"), description: t("creator.navAboutHint"), icon: BookOpen, to: "/about" },
            ],
        },
    ];
}

function WorkspaceSwitcher({ collapsed, onNavigate, onCollapse }: { collapsed: boolean; onNavigate: () => void; onCollapse: () => void }) {
    const { t } = useTranslation();
    const teamsEnabled = useUserStore((state) => state.features.teamsEnabled);
    const { pathname } = useLocation();
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    return (
        <div className={cn("app-workspace-sidebar-brand-row relative shrink-0", collapsed && "is-collapsed")}>
            {teamsEnabled && teamIdFromPath(pathname) ? (
                <TeamSpaceSwitcher collapsed={collapsed} onNavigate={onNavigate} />
            ) : (
                <Link to="/home" onClick={onNavigate} className="app-workspace-sidebar-brand-button group" aria-label={t("shell.brandHome", { brand: brandName })}>
                    <YingxueBrandLockup variant="adaptive" className="aspect-[184/47] w-full" />
                </Link>
            )}
            {!collapsed ? (
                <button type="button" className="product-icon-button app-workspace-brand-toggle" aria-label={t("shell.collapseSidebar")} title={t("shell.collapseSidebar")} aria-expanded="true" onClick={onCollapse}>
                    <PanelLeftClose aria-hidden />
                </button>
            ) : null}
        </div>
    );
}

function NavItem({
    item,
    activeId,
    onSelect,
    onOpenSearch,
    onLogout,
    level = 0,
    collapsed = false,
    showDescriptions = false,
}: {
    item: WorkspaceNavItem;
    activeId: string;
    onSelect: (id: string) => void;
    onOpenSearch: () => void;
    onLogout: () => void;
    level?: number;
    collapsed?: boolean;
    showDescriptions?: boolean;
}) {
    const { t } = useTranslation();
    const isActive = activeId === item.id || (item.id === "settings" && activeId.startsWith("settings:"));
    const hasChildren = Boolean(item.children?.length);
    const [isOpen, setIsOpen] = useState(false);
    const reducedMotion = useReducedMotion();

    // 激活分支自动展开（如设置分区子项），保证当前位置可见。
    useEffect(() => {
        if (isActive && hasChildren) setIsOpen(true);
    }, [isActive, hasChildren]);

    const Icon = item.icon;
    const rowStyle = !collapsed && level ? ({ paddingLeft: `${level * 12 + 8}px` } as CSSProperties) : undefined;

    const collapsedTitle = COLLAPSED_TITLE_KEYS[item.id] ? t(COLLAPSED_TITLE_KEYS[item.id]) : item.title.slice(0, 2);
    const rowContent = (
        <>
            <span className="app-workspace-nav-main flex min-w-0 items-center gap-2">
                {Icon ? (
                    <span className="app-workspace-nav-icon" aria-hidden>
                        <Icon className="size-4 shrink-0" strokeWidth={1.75} />
                    </span>
                ) : (
                    <span className="size-1.5 shrink-0 rounded-full bg-current opacity-40" aria-hidden />
                )}
                <span className={cn("app-workspace-nav-title truncate", collapsed && "sr-only")}>{collapsed ? collapsedTitle : item.title}</span>
            </span>
            <span className="app-workspace-nav-meta flex shrink-0 items-center gap-2">
                {item.shortcut ? <Kbd className="hidden group-hover:inline-flex">{item.shortcut}</Kbd> : null}
                {item.badge !== undefined ? <span className="flex min-w-5 items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[var(--fs-tiny)] font-medium tabular-nums text-primary">{item.badge}</span> : null}
                {hasChildren ? <ChevronRight className={cn("size-3.5 shrink-0 text-foreground/40 transition-transform duration-200", isOpen && "rotate-90")} strokeWidth={2} /> : null}
            </span>
        </>
    );

    const rowClassName = cn(
        "app-workspace-nav-link group relative isolate flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--r-md)] px-3 py-2 text-[var(--fs-body)] transition-[color,transform] duration-200 select-none",
        collapsed && "is-collapsed",
        isActive ? "is-active font-medium" : "text-foreground/62 hover:bg-surface-hover hover:text-foreground",
    );
    const activePill = isActive ? <motion.span layoutId="workspace-nav-active-pill" className="app-workspace-nav-active-pill" aria-hidden transition={reducedMotion ? { duration: 0 } : aceternityMotion.spring.dock} /> : null;

    const handleClick = () => {
        if (item.action === "search") {
            onOpenSearch();
            return;
        }
        if (item.action === "logout") {
            onLogout();
            return;
        }
        if (hasChildren) {
            setIsOpen((open) => !open);
            return;
        }
        if (item.to === "/" || item.to === "/create") trackSiteTrafficAction("open_create");
        if (item.to === "/ecommerce") trackSiteTrafficAction("open_ecommerce");
        onSelect(item.id);
    };

    // 局部 const：闭包内 TS 保留窄化，供 preload 回调使用。
    const linkTo = item.to;

    const row = linkTo ? (
        <Link
            to={linkTo}
            viewTransition
            aria-current={isActive ? "page" : undefined}
            className={rowClassName}
            data-nav-id={item.id}
            style={rowStyle}
            aria-label={collapsed ? item.title : undefined}
            onClick={handleClick}
            onFocus={() => preloadWorkspaceRoute(linkTo)}
            onPointerDown={() => preloadWorkspaceRoute(linkTo)}
            onPointerEnter={() => preloadWorkspaceRoute(linkTo)}
        >
            {activePill}
            {rowContent}
        </Link>
    ) : (
        <button type="button" className={rowClassName} data-nav-id={item.id} style={rowStyle} aria-label={collapsed ? item.title : undefined} onClick={handleClick} aria-expanded={hasChildren ? isOpen : undefined}>
            {activePill}
            {rowContent}
        </button>
    );
    return (
        <div className="flex w-full flex-col">
            {showDescriptions ? (
                <Tooltip
                    placement="right"
                    title={
                        <>
                            <strong>{item.title}</strong>
                            {item.description ? <div>{item.description}</div> : null}
                        </>
                    }
                    mouseEnterDelay={0.35}
                >
                    {row}
                </Tooltip>
            ) : (
                row
            )}
            {hasChildren && !collapsed ? (
                <div className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-in-out", isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                    <div className="relative flex min-h-0 flex-col gap-0.5 overflow-hidden pt-0.5">
                        {item.children!.map((child) => (
                            <NavItem key={child.id} item={child} activeId={activeId} onSelect={onSelect} onOpenSearch={onOpenSearch} onLogout={onLogout} level={level + 1} showDescriptions={showDescriptions} />
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function NavGroup({
    group,
    activeId,
    onNavigate,
    onOpenSearch,
    onLogout,
    collapsed,
    showDescriptions,
}: {
    group: WorkspaceNavGroup;
    activeId: string;
    onNavigate: () => void;
    onOpenSearch: () => void;
    onLogout: () => void;
    collapsed: boolean;
    showDescriptions: boolean;
}) {
    return (
        <div className="app-workspace-nav-group flex shrink-0 flex-col gap-1">
            {group.heading && !collapsed ? <div className="px-3 text-[var(--fs-micro)] leading-[17px] text-foreground/55">{group.heading}</div> : null}
            <div className="flex flex-col gap-1">
                {group.items.map((item) => (
                    <NavItem key={item.id} item={item} activeId={activeId} onSelect={onNavigate} onOpenSearch={onOpenSearch} onLogout={onLogout} collapsed={collapsed} showDescriptions={showDescriptions} />
                ))}
            </div>
        </div>
    );
}

export function workspaceNavActiveId(pathname: string, section?: string | null) {
    const segments = pathname.split("/").filter(Boolean);
    const slug = segments[0] || "home";
    if (slug === "create") return "home";
    if (slug === "toolbox" && (segments[1] === "image" || segments[1] === "video")) return `toolbox-${segments[1]}`;
    if (slug === "settings" && section === "channels") return "api-keys";
    return slug === "settings" && section ? `settings:${section}` : slug;
}

export function WorkspaceSidebarNav({ collapsed, onNavigate, onOpenSearch, onExpand, onCollapse }: { collapsed: boolean; onNavigate: () => void; onOpenSearch: () => void; onExpand: () => void; onCollapse: () => void }) {
    const { pathname } = useLocation();
    const [searchParams] = useSearchParams();
    const features = useUserStore((state) => state.features);
    const user = useUserStore((state) => state.user);
    const referralAvailable = useUserStore((state) => state.referralAvailable);
    const { handleLogout } = useWorkspaceLogout();
    const { t, i18n } = useTranslation();
    const canUseSkills = useSkillLibraryAccess();
    const personalNav = useMemo(() => buildNav(features, t, canUseSkills, Boolean(user && referralAvailable)), [features, t, i18n.language, canUseSkills, user, referralAvailable]);
    const preferenceOwner = user?.id || "guest";
    const showDescriptions = useAppearancePreferencesStore((state) => state.byUser[preferenceOwner]?.showNavDescriptions ?? true);
    const animateIcons = useAppearancePreferencesStore((state) => state.byUser[preferenceOwner]?.animateNavIcons ?? true);
    const savePreferences = useAppearancePreferencesStore((state) => state.update);
    const [displayOpen, setDisplayOpen] = useState(false);
    const teamId = features.teamsEnabled ? teamIdFromPath(pathname) : undefined;
    const base = teamId ? `/teams/${encodeURIComponent(teamId)}` : "";
    const groups: WorkspaceNavGroup[] = teamId
        ? [
              {
                  items: [
                      ...personalNav[0].items.filter((item) => item.id === "canvas" || item.id === "assets" || (features.creditsEnabled && item.id === "home")).map((item) => ({ ...item, to: `${base}${item.id === "home" ? "/create" : item.to}` })),
                      { id: "team-members", title: "成员与邀请", icon: Users, to: `${base}/members` },
                      ...(features.creditsEnabled ? [{ id: "team-wallet", title: "团队积分", icon: Wallet, to: `${base}/wallet` }] : []),
                  ],
              },
          ]
        : personalNav.filter((group) => group.items.length);
    const section = pathname.slice(base.length).split("/")[1];
    const activeId = teamId && (section === "members" || section === "wallet") ? `team-${section}` : pathname === "/teams" ? "teams" : workspaceNavActiveId(pathname.slice(base.length) || "/canvas", searchParams.get("section"));
    const footerActionClass = cn("app-workspace-sidebar-footer-action flex w-full items-center gap-[11px] text-foreground/75 hover:bg-surface-hover hover:text-foreground", collapsed && "justify-center");

    const scrollRef = useRef<HTMLDivElement>(null);
    const sectionsRef = useRef<HTMLDivElement>(null);
    const [scrollState, setScrollState] = useState({ hasTopFade: false, hasBottomFade: false });
    const handleScroll = () => {
        const element = scrollRef.current;
        if (!element) return;
        const { scrollTop, scrollHeight, clientHeight } = element;
        const next = {
            hasTopFade: scrollTop > 0,
            hasBottomFade: scrollTop + clientHeight < scrollHeight - 1,
        };
        setScrollState((previous) => (previous.hasTopFade === next.hasTopFade && previous.hasBottomFade === next.hasBottomFade ? previous : next));
    };
    useEffect(() => {
        handleScroll();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(handleScroll);
        if (scrollRef.current) observer.observe(scrollRef.current);
        if (sectionsRef.current) observer.observe(sectionsRef.current);
        return () => observer.disconnect();
    }, []);

    return (
        <div
            className={cn("app-workspace-sidebar-nav flex h-full shrink-0 flex-col", collapsed && "is-collapsed")}
            data-nav-icon-motion={animateIcons ? "on" : "off"}
            onClick={(event) => {
                const target = event.target;
                if (!collapsed || event.defaultPrevented || !(target instanceof Element) || !event.currentTarget.contains(target)) return;
                if (target.closest('a, button, input, textarea, select, [role="button"], [role="menu"], [role="dialog"]')) return;
                onExpand();
            }}
        >
            {collapsed ? (
                <button type="button" className="sr-only focus:not-sr-only" aria-expanded="false" onClick={onExpand}>
                    {t("shell.expandSidebarMenu")}
                </button>
            ) : null}
            <WorkspaceSwitcher collapsed={collapsed} onNavigate={onNavigate} onCollapse={onCollapse} />
            {!teamId && (
                <Link
                    className={cn("app-workspace-new-project", collapsed && "is-collapsed")}
                    to={user ? "/canvas?mode=new" : authPageURL("login", "/canvas?mode=new")}
                    onClick={onNavigate}
                    aria-label={t("creator.newProject")}
                    title={collapsed ? t("creator.newProject") : undefined}
                >
                    <Plus size={16} aria-hidden />
                    {!collapsed && t("creator.newProject")}
                </Link>
            )}

            <LayoutGroup id="workspace-sidebar-nav">
                <div
                    ref={scrollRef}
                    onScroll={handleScroll}
                    className={cn(
                        "app-workspace-sidebar-scroll-area flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-3 pt-7",
                        collapsed && "is-collapsed",
                        scrollState.hasTopFade && "has-top-fade",
                        scrollState.hasBottomFade && "has-bottom-fade",
                    )}
                >
                    <div ref={sectionsRef} className="w-full shrink-0">
                        <nav className="app-workspace-sidebar-navigation grid gap-3" aria-label={t("nav.sections.create")}>
                            {groups.map((group, index) => (
                                <NavGroup key={index} group={group} activeId={activeId} onNavigate={onNavigate} onOpenSearch={onOpenSearch} onLogout={() => void handleLogout()} collapsed={collapsed} showDescriptions={showDescriptions} />
                            ))}
                        </nav>
                    </div>
                </div>
            </LayoutGroup>

            {user && !teamId && (
                <div className={cn("app-workspace-sidebar-account", collapsed && "is-collapsed")}>
                    <WorkspaceSidebarCheckin collapsed={collapsed} />
                    <WorkspaceSidebarStorageMeter collapsed={collapsed} />
                </div>
            )}

            {!teamId && (
                <div className="app-workspace-sidebar-footer grid shrink-0 gap-1.5">
                    <AppChangelogButton showLabel={!collapsed} icon={<Bell aria-hidden size={16} />} className={footerActionClass} sidebar={collapsed ? "collapsed" : "expanded"} />
                    {!teamId && (
                        <Popover
                            trigger="click"
                            placement="rightBottom"
                            arrow={false}
                            open={displayOpen}
                            onOpenChange={setDisplayOpen}
                            rootClassName="workspace-nav-preferences"
                            content={
                                <div role="dialog" aria-label={t("creator.navigation")} className="workspace-nav-preferences-body">
                                    <div className="workspace-nav-preferences-heading">
                                        <strong>{t("creator.navigation")}</strong>
                                        <button type="button" aria-label={t("common.cancel")} onClick={() => setDisplayOpen(false)}>
                                            <X size={16} />
                                        </button>
                                    </div>
                                    <div className="workspace-nav-preferences-row">
                                        <label htmlFor="workspace-nav-descriptions">
                                            <strong>{t("creator.navDescriptions")}</strong>
                                            <span>{t("creator.navDescriptionHover")}</span>
                                        </label>
                                        <Switch id="workspace-nav-descriptions" size="sm" checked={showDescriptions} onChange={(checked) => savePreferences(preferenceOwner, { showNavDescriptions: checked })} aria-label={t("creator.navDescriptions")} />
                                    </div>
                                    <div className="workspace-nav-preferences-row">
                                        <label htmlFor="workspace-nav-icon-motion">
                                            <strong>{t("creator.navIconMotion")}</strong>
                                            <span>{t("creator.navIconMotionHint")}</span>
                                        </label>
                                        <Switch id="workspace-nav-icon-motion" size="sm" checked={animateIcons} onChange={(checked) => savePreferences(preferenceOwner, { animateNavIcons: checked })} aria-label={t("creator.navIconMotion")} />
                                    </div>
                                    <p>{t("creator.navPreferencesHint")}</p>
                                </div>
                            }
                        >
                            <button type="button" aria-label={t("creator.navigation")} aria-expanded={displayOpen} aria-haspopup="dialog" title={t("creator.navigation")} className={footerActionClass}>
                                <Settings2 className="size-4" />
                                {!collapsed && t("creator.navigation")}
                            </button>
                        </Popover>
                    )}
                    {!teamId && <WorkspaceHelpMenu collapsed={collapsed} onNavigate={onNavigate} className={footerActionClass} />}
                </div>
            )}
        </div>
    );
}
