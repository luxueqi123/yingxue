import { Blocks, CodeXml, Coins, Crown, Ellipsis, KeyRound, PanelLeftClose, PanelLeftOpen, Palette } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { currentLocale } from "@/i18n";

import { TopbarFeedbackButton } from "@/components/feedback/topbar-feedback-button";
import { SystemAnnouncementCenter } from "@/components/layout/system-announcement-center";
import { WorkspaceAccountMenu } from "@/components/layout/workspace-account-menu";
import { useThemePack } from "@/themes/use-theme-pack";
import { WorkspaceTopBarExtensionSlot } from "@/components/layout/workspace-top-bar-extension";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { LanguageMenu } from "@/components/layout/language-menu";
import { useThemeStore } from "@/stores/use-theme-store";
import { selectNavigationFeatures, useUserStore } from "@/stores/use-user-store";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useWalletBalance } from "@/hooks/use-wallet-balance";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useSpaceCreditOverview } from "@/hooks/use-space-credit-overview";
import { openWorkspaceWallet } from "@/lib/workspace-wallet";
import { workspacePageTitleKey } from "@/lib/workspace-page-title";
import { teamCredits, teamIdFromPath } from "@/lib/team-query-keys";
import { openSpaceDirectory } from "./team-space-directory";

const TeamInvitationTrigger = lazy(() => import("./team-invitation-center").then((module) => ({ default: module.TeamInvitationTrigger })));
const McpQuickConnectModal = lazy(() => import("./mcp-quick-connect-modal").then((module) => ({ default: module.McpQuickConnectModal })));
const WorkspaceAppearanceDialog = lazy(() => import("./workspace-appearance-dialog"));

export function WorkspaceTopBar({ sidebarOpen, onToggleSidebar }: { sidebarOpen: boolean; onToggleSidebar: () => void }) {
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    const { t } = useTranslation();
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const user = useUserStore((state) => state.user);
    const creditsEnabled = useUserStore((state) => state.features.creditsEnabled);
    const teamsEnabled = useUserStore((state) => state.features.teamsEnabled);
    const { creatorMcpEnabled, customChannelsEnabled } = useUserStore(selectNavigationFeatures);
    const pluginCenterEnabled = useUserStore((state) => state.features.pluginCenterEnabled);
    const BalanceMark = useThemePack()?.creditMark ?? Coins;
    const { pathname } = useLocation();
    const teamId = teamIdFromPath(pathname);
    const { availableMicrocredits } = useWalletBalance(user?.id, creditsEnabled && !teamsEnabled);
    const overview = useSpaceCreditOverview();
    const data = overview.isError ? undefined : overview.data;
    const scopedCredit = data?.spaces.find((space) => space.teamId === teamId);
    const spaceCredit = teamId ? scopedCredit : data?.personal;
    const spaceBalance = spaceCredit ? teamCredits(spaceCredit.availableMicrocredits, 2) : "—";
    const spaceTitle = teamId ? "本空间积分" : "个人积分";
    const teamTotal =
        !teamId && data?.spaces.length
            ? `团队 ${teamCredits(
                  data.spaces.reduce((sum, space) => sum + space.availableMicrocredits, 0),
                  2,
              )}`
            : "";
    const spaceLabel = [spaceTitle, spaceBalance, teamTotal].filter(Boolean).join(" ") + "，查看各空间额度";
    const sectionKey = workspacePageTitleKey(pathname);
    const pageTitle = teamId ? scopedCredit?.name || "团队空间" : pathname === "/teams" ? "公司与团队" : sectionKey ? t(sectionKey) : brandName;
    const navigate = useNavigate();
    const balance = availableMicrocredits === null ? "--" : (availableMicrocredits / 1_000_000).toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
    const compact = useMediaQuery("(max-width: 640px)");
    const showQuickLinks = useMediaQuery("(min-width: 1120px)");
    const [mcpOpen, setMcpOpen] = useState(false);
    useEffect(() => {
        if (!creatorMcpEnabled) setMcpOpen(false);
    }, [creatorMcpEnabled]);
    const [utilitiesOpen, setUtilitiesOpen] = useState(false);
    const [appearanceOpen, setAppearanceOpen] = useState(false);
    const utilityRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        setUtilitiesOpen(false);
    }, [pathname, compact]);
    useEffect(() => {
        if (!utilitiesOpen) return;
        const closeOutside = (event: PointerEvent) => {
            if (!utilityRef.current?.contains(event.target as Node)) setUtilitiesOpen(false);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            setUtilitiesOpen(false);
            utilityRef.current?.querySelector<HTMLButtonElement>("[aria-expanded]")?.focus();
        };
        document.addEventListener("pointerdown", closeOutside);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeOutside);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [utilitiesOpen]);
    const utilities = (
        <div id="workspace-topbar-utilities" hidden={compact && !utilitiesOpen} className={compact ? "workspace-mobile-utilities" : "app-workspace-topbar-utilities"}>
            <LanguageMenu />
            {user ? (
                <button
                    type="button"
                    className="app-workspace-topbar-icon-button"
                    aria-label={t("workspaceAppearance.title")}
                    title={t("workspaceAppearance.title")}
                    aria-haspopup="dialog"
                    onClick={() => {
                        setUtilitiesOpen(false);
                        setAppearanceOpen(true);
                    }}
                >
                    <Palette aria-hidden />
                </button>
            ) : null}
            {user ? <TopbarFeedbackButton /> : null}
            {user && teamsEnabled ? (
                <Suspense fallback={null}>
                    <TeamInvitationTrigger userId={user.id} />
                </Suspense>
            ) : null}
            {user ? <SystemAnnouncementCenter userId={user.id} className="app-workspace-topbar-icon-button" autoOpen /> : null}
            <AnimatedThemeToggler className="app-workspace-topbar-icon-button" theme={theme} onThemeChange={setTheme} aria-label={t("shell.toggleTheme")} />
        </div>
    );

    return (
        <header className="app-workspace-topbar">
            {user && appearanceOpen ? (
                <Suspense fallback={null}>
                    <WorkspaceAppearanceDialog key={user.id} userId={user.id} onClose={() => setAppearanceOpen(false)} />
                </Suspense>
            ) : null}
            <button type="button" className="app-workspace-mobile-menu app-workspace-topbar-icon-button" aria-expanded={sidebarOpen} aria-label={sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")} onClick={onToggleSidebar}>
                {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </button>
            <WorkspaceTopBarExtensionSlot />
            <div className="app-workspace-topbar-actions">
                {showQuickLinks && !teamId && (
                    <div className="workspace-topbar-quick-links">
                        {creatorMcpEnabled && (
                            <button type="button" className="workspace-topbar-quick-link" onClick={() => setMcpOpen(true)} title="让 AI Agent 帮你做片 · MCP / API">
                                <CodeXml className="size-3.5" aria-hidden />
                                <span>MCP / API</span>
                            </button>
                        )}
                        {pluginCenterEnabled && (
                            <Link className="workspace-topbar-quick-link" to="/plugins">
                                <Blocks className="size-3.5" aria-hidden />
                                <span>{t("nav.tools.plugins")}</span>
                            </Link>
                        )}
                        {customChannelsEnabled && (
                            <Link className="workspace-topbar-quick-link" to="/api-keys">
                                <KeyRound className="size-3.5" aria-hidden />
                                <span>{t("creator.byok")}</span>
                            </Link>
                        )}
                    </div>
                )}
                {creditsEnabled && !compact && (
                    <div className="app-workspace-topbar-wallet">
                        {teamsEnabled && user ? (
                            <button type="button" className="app-workspace-topbar-credit-pill space-credit-pill" aria-haspopup="dialog" aria-label={spaceLabel} title={spaceLabel} onClick={openSpaceDirectory}>
                                <BalanceMark aria-hidden />
                                <span>{spaceTitle}</span>
                                <strong>{spaceBalance}</strong>
                                {teamTotal && <small>{teamTotal}</small>}
                            </button>
                        ) : (
                            <button type="button" className="app-workspace-topbar-credit-pill" aria-label={t("shell.openWallet", { balance })} onClick={() => (user ? openWorkspaceWallet() : navigate(`/login?next=${encodeURIComponent("/wallet")}`))}>
                                <BalanceMark aria-hidden />
                                <span>{t("shell.credits")}</span>
                                <strong>{balance}</strong>
                            </button>
                        )}
                        {teamsEnabled && teamId ? (
                            <Link className="app-workspace-topbar-topup" to={`/teams/${encodeURIComponent(teamId)}/wallet`}>
                                查看额度
                            </Link>
                        ) : (
                            <>
                                <Link className="app-workspace-topbar-topup" to="/pricing?purchase=credits">
                                    {t("creator.creditShop")}
                                </Link>
                                <Link className="app-workspace-topbar-topup workspace-topbar-vip-link" to="/pricing">
                                    <Crown className="size-3.5" aria-hidden />
                                    <span>{t("creator.joinMembership")}</span>
                                    <em className="workspace-topbar-vip-badge">5折</em>
                                </Link>
                            </>
                        )}
                    </div>
                )}
                <div className="workspace-topbar-secondary-actions">
                    <div ref={utilityRef} className="workspace-topbar-utility-container">
                        {compact ? (
                            <button
                                type="button"
                                className="app-workspace-topbar-icon-button"
                                aria-label={t("shell.account.actions")}
                                aria-expanded={utilitiesOpen}
                                aria-controls="workspace-topbar-utilities"
                                onClick={() => setUtilitiesOpen((open) => !open)}
                            >
                                <Ellipsis aria-hidden />
                            </button>
                        ) : null}
                        {utilities}
                    </div>
                    <WorkspaceAccountMenu showSpaceCredits={compact && creditsEnabled && teamsEnabled} />
                </div>
            </div>
            {creatorMcpEnabled && mcpOpen && (
                <Suspense fallback={null}>
                    <McpQuickConnectModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
                </Suspense>
            )}
        </header>
    );
}
