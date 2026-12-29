import { lazy, Suspense, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "react-router";
import ConfigProvider from "antd/es/config-provider";
import { AppWorkspaceShell } from "@/components/layout/app-top-nav";
import { cn } from "@/lib/utils";
import { isSpatialWorkbenchPath, workspacePagePath } from "@/lib/workspace-routes";
import { getWorkspaceAntThemeConfig } from "@/lib/app-theme";
import { workspaceAgentPage } from "@/lib/agent-page-context";
import { useGlobalAgentStore } from "@/stores/use-global-agent-store";
import { useWorkspaceButtonFeedback } from "@/hooks/use-workspace-button-feedback";
import { useUserStore } from "@/stores/use-user-store";
import { useAgentPanelDock } from "@/components/canvas/use-agent-panel-dock";
import { TeamSpaceDirectoryHost } from "@/components/layout/team-space-directory";
import { getFeatureAvailability } from "@/services/api/auth";
import "@/styles/workspace-product.css";
import "@/styles/workspace-menus.css";
const workspaceTheme = getWorkspaceAntThemeConfig();
const GlobalAgentPanel = lazy(() => import("@/components/canvas/canvas-cloud-agent-panel").then((module) => ({ default: module.CanvasCloudAgentPanel })));
const AgentPageActivity = lazy(() => import("@/components/layout/agent-page-activity").then((module) => ({ default: module.AgentPageActivity })));

const TeamInvitationCenter = lazy(() => import("@/components/layout/team-invitation-center").then((module) => ({ default: module.TeamInvitationCenter })));

export default function UserLayout({ children }: { children: ReactNode }) {
    const { pathname, search, state: routeState } = useLocation();
    const adminWorkspace = pathname === "/admin" || pathname.startsWith("/admin/");
    const teamWorkspace = pathname.startsWith("/teams/");
    const spatialWorkbench = isSpatialWorkbenchPath(pathname);
    const canvasEditor = /^\/canvas\/[^/]+(?:\/|$)/.test(workspacePagePath(pathname));
    const productWorkspace = !adminWorkspace && !canvasEditor;
    const userId = useUserStore((state) => state.user?.id);
    const admin = useUserStore((state) => state.user?.role === "admin");
    const features = useUserStore((state) => state.features);
    const referralAvailable = useUserStore((state) => state.referralAvailable);
    const pageActivity = useGlobalAgentStore((state) => state.pageActivity);
    useEffect(() => {
        if (pageActivity?.status !== "running" || pageActivity.kind !== "navigation" || !pageActivity.target) return;
        if (`${pathname}${search}` === pageActivity.target) useGlobalAgentStore.getState().finishPageActivity(pageActivity.id, "success");
    }, [pageActivity, pathname, search]);
    useLayoutEffect(() => {
        const binding = userId && workspaceAgentPage(pathname, { admin, features, referralAvailable });
        if (!binding) return;
        useGlobalAgentStore.getState().setPage(binding);
        return () => {
            const current = useGlobalAgentStore.getState().page?.context;
            if (current?.kind === "workspace" && current.pageId === binding.context.pageId) useGlobalAgentStore.getState().setPage(null);
        };
    }, [pathname, userId, admin, features, referralAvailable]);
    const teamsEnabled = useUserStore((state) => state.features.teamsEnabled);
    useEffect(() => {
        if (!userId || adminWorkspace) return;
        let active = true;
        const refresh = async () => {
            if (document.visibilityState !== "visible") return;
            try {
                const { features } = await getFeatureAvailability();
                if (active && useUserStore.getState().user?.id === userId) useUserStore.getState().setFeatures(features);
            } catch (error) {
                if (active) console.warn("工作台功能开放状态刷新失败", error);
            }
        };
        document.addEventListener("visibilitychange", refresh);
        return () => {
            active = false;
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [userId, adminWorkspace]);
    // 画布自己为停靠栏留位，外层工作区保持全宽，避免裁掉顶栏右侧的操作。
    const agentDock = useAgentPanelDock();
    const agentDocked = Boolean(userId) && !productWorkspace && !adminWorkspace && agentDock.active;
    useWorkspaceButtonFeedback(productWorkspace);
    const creationWorkspace = pathname === "/" || pathname === "/home" || pathname === "/create";
    const wasCanvasEditorRef = useRef(canvasEditor);
    useLayoutEffect(() => {
        if (teamWorkspace) useGlobalAgentStore.getState().reset();
    }, [teamWorkspace]);
    // 从画布编辑器回到创作首页时收起 Agent：画布里停靠在右侧的面板到首页会变成浮窗，挡住首页。
    // 只收起面板，对话和运行照常继续；在绘制前收起，首页不会先闪出浮窗。
    useLayoutEffect(() => {
        const leftCanvasEditor = wasCanvasEditorRef.current && !canvasEditor;
        wasCanvasEditorRef.current = canvasEditor;
        if (leftCanvasEditor && creationWorkspace && !routeState?.agentNavigation) useGlobalAgentStore.getState().closeAgent();
    }, [canvasEditor, creationWorkspace, routeState]);

    useLayoutEffect(() => {
        // Ant Design 浮层挂载在 body，必须用路由级标记隔离用户工作台与画布编辑器、运营后台。
        document.body.classList.toggle("app-user-overlays", !adminWorkspace);
        document.body.classList.toggle("app-spatial-overlays", spatialWorkbench);
        document.body.classList.toggle("app-product-overlays", productWorkspace);
        return () => {
            document.body.classList.remove("app-user-overlays");
            document.body.classList.remove("app-spatial-overlays");
            document.body.classList.remove("app-product-overlays");
        };
    }, [adminWorkspace, spatialWorkbench, productWorkspace]);
    const globalAgent =
        userId && !teamWorkspace ? (
            <Suspense fallback={null}>
                <GlobalAgentPanel key={userId} />
            </Suspense>
        ) : null;
    if (adminWorkspace)
        return (
            <>
                {children}
                {globalAgent}
            </>
        );
    return (
        <ConfigProvider
            theme={productWorkspace ? workspaceTheme : undefined}
            select={productWorkspace ? { classNames: { popup: { root: "workspace-quiet-popup" } } } : undefined}
            dropdown={productWorkspace ? { classNames: { root: "workspace-quiet-popup" } } : undefined}
            popover={productWorkspace ? { classNames: { root: "workspace-quiet-popup" } } : undefined}
        >
            {adminWorkspace ? (
                children
            ) : (
                <div
                    className={cn("app-user-workspace h-dvh overflow-hidden text-foreground", spatialWorkbench && "app-spatial-workspace", productWorkspace && "app-product-workspace")}
                    style={agentDocked ? ({ "--agent-dock-width": `${agentDock.width}px` } as CSSProperties) : undefined}
                    data-agent-docked={agentDocked || undefined}
                >
                    <AppWorkspaceShell>{children}</AppWorkspaceShell>
                </div>
            )}
            {globalAgent}
            {userId ? (
                <Suspense fallback={null}>
                    <AgentPageActivity />
                </Suspense>
            ) : null}
            {!adminWorkspace && userId && teamsEnabled ? (
                <>
                    <TeamSpaceDirectoryHost key={`directory:${userId}`} userId={userId} />
                    <Suspense fallback={null}>
                        <TeamInvitationCenter key={userId} />
                    </Suspense>
                </>
            ) : null}
        </ConfigProvider>
    );
}
