import { lazy, Suspense, type ReactNode, useDeferredValue, useMemo } from "react";
import { createBrowserRouter, Navigate, Outlet, redirectDocument, useLocation, useMatches, useOutlet, type RouteObject } from "react-router";
import { lazyAdminPage } from "@/pages/admin/admin-page-loader";

import { workspaceRoutePages } from "@/lib/workspace-route-modules";
import { AuthDialogHost } from "@/components/auth/auth-dialog-host";
import { AuthSessionHydrator } from "@/components/auth/auth-session-hydrator";
import { RequireAuth } from "@/components/auth/require-auth";
import { RequireSkillAdmin } from "@/components/auth/require-skill-admin";
// 功能开关守卫包在页面 Suspense 之外，懒加载会让整个工作区退回全屏加载页；体积很小，直接静态引入。
import { RequireFeature } from "@/components/auth/require-feature";

import { StudioOpening } from "@/pages/projects/studio/studio-opening";

const AuthScene = lazy(() => import("@/pages/auth/auth-scene").then((module) => ({ default: module.AuthScene })));
const RouteErrorContent = lazy(() => import("@/pages/route-error"));
import { isGuestWorkspacePath } from "@/lib/guest-workspace";
import { isIsolatedDevRepro } from "@/lib/dev-repro";
import { teamIdFromPath } from "@/lib/team-query-keys";
import { workspaceTeamId } from "@/lib/workspace-routes";
import { startContentToolboxCatalog, startVideoTemplateCatalog } from "@/pages/workbench/creator-catalog-query";

function RouteErrorPage() {
    return (
        <Suspense fallback={null}>
            <span hidden data-route-error="" />
            <RouteErrorContent />
        </Suspense>
    );
}

const UserLayout = lazy(() => import("@/layouts/user-layout"));
const AdminPage = lazy(() => import("@/pages/admin"));
const EcommerceManagementPage = lazyAdminPage(() => import("@/pages/admin/ecommerce-management-page"));
const EcommerceAgentConfigPage = lazyAdminPage(() => import("@/pages/admin/ecommerce-agent-config-page"));
const AnalyticsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.AnalyticsPage })));
const TrafficPage = lazyAdminPage(() => import("@/pages/admin/traffic/traffic-page"));
const AnnouncementsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.AnnouncementsPage })));
const BannerAnnouncementsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.BannerAnnouncementsPage })));
const StorageResourcesPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.StorageResourcesPage })));
const CreditOperationsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.CreditOperationsPage })));
const AccessSettingsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.AccessSettingsPage })));
const SMSSettingsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.SMSSettingsPage })));
const EmailSettingsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.EmailSettingsPage })));
const FeatureAvailabilityPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.FeatureAvailabilityPage })));
const AgentLessonsPage = lazyAdminPage(() => import("@/pages/admin/admin-route-pages").then((module) => ({ default: module.AgentLessonsPage })));
const ChannelsPage = lazyAdminPage(() => import("@/pages/admin/channels/channels-page"));
const RequestProtocolsPage = lazyAdminPage(() => import("@/pages/admin/request-protocols/protocols-page"));
const LogicalModelsPage = lazyAdminPage(() => import("@/pages/admin/logical-models/logical-models-page"));
const AdminPluginsPage = lazyAdminPage(() => import("@/pages/admin/plugins/plugins-page"));
const AdminOfficialAssetsPage = lazyAdminPage(() => import("@/pages/admin/official-assets-page"));
const AdminDiscoverCanvasesPage = lazyAdminPage(() => import("@/pages/admin/discover-canvases-page"));
const AdminOfficialAssetRecommendationsPage = lazyAdminPage(() => import("@/pages/admin/official-asset-recommendations-page"));
const AdminMCPPage = lazyAdminPage(() => import("@/pages/admin/mcp/mcp-page"));
const SkillCurationPage = lazyAdminPage(() => import("@/pages/admin/skill-curation-page"));
const AdminSkillsPage = lazyAdminPage(() => import("@/pages/admin/skills/skills-page"));
const AdminSkillWorkbenchPage = lazyAdminPage(() => import("@/pages/admin/skills/admin-skill-workbench-page"));
const AdminPaymentsPage = lazyAdminPage(() => import("@/pages/admin/payments/payments-page"));
const AdminMembershipPage = lazyAdminPage(() => import("@/pages/admin/membership"));
const AdminMembershipPreviewPage = lazyAdminPage(() => import("@/pages/dev/membership-preview-lab"));
const MembershipPage = workspaceRoutePages.pricing;
const CreatorCatalog = workspaceRoutePages.toolbox;
const CreatorVideoTemplates = workspaceRoutePages.videoTemplates;
const CreatorTemplateDetail = workspaceRoutePages.templateDetail;
const GuidePage = workspaceRoutePages.guide;
const ChangelogPage = workspaceRoutePages.changelog;
const CreatorAccessPage = lazy(() => import("@/pages/settings/creator-access-page"));
const CreatorByokPage = lazy(() => import("@/pages/settings/creator-byok-page"));
const LogsPage = lazyAdminPage(() => import("@/pages/admin/logs/logs-page"));
const LoginLogsPage = lazyAdminPage(() => import("@/pages/admin/login-logs/login-logs-page"));
const EmailLogsPage = lazyAdminPage(() => import("@/pages/admin/email-logs/email-logs-page"));
const RuntimePolicySettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/runtime-policy-settings-page"));
const AppearanceSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/appearance-settings-page"));
const DrawingEngineSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/drawing-engine-settings-page"));
const StorageSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/storage-settings-page"));
const DatabaseBackupSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/database-backup-settings-page"));
const ArkPrivateAssetsSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/ark-private-assets-settings-page"));
const ResponseInterceptionSettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/response-interception-settings-page"));
const ThirdPartySettingsPage = lazyAdminPage(() => import("@/pages/admin/settings/libtv-settings-page"));
const WorkbenchToolsPage = lazyAdminPage(() => import("@/pages/admin/workbench-tools/workbench-tools-page"));
const PoseLibraryAdminPage = lazyAdminPage(() => import("@/pages/admin/pose-library/pose-library-page"));
const SystemUpdatePage = lazyAdminPage(() => import("@/pages/admin/settings/system-update-page"));
const SystemPerformancePage = lazyAdminPage(() => import("@/pages/admin/settings/system-performance-page"));
const StoryboardPromptsPage = lazyAdminPage(() => import("@/pages/admin/storyboard-prompts/storyboard-prompts-page"));
const AdminFeedbacksPage = lazyAdminPage(() => import("@/pages/admin/feedbacks/feedbacks-page"));
const AdminWorksPage = lazyAdminPage(() => import("@/pages/admin/works/works-page"));
const MyWorksPage = lazy(() => import("@/pages/works"));
const UsersPage = lazyAdminPage(() => import("@/pages/admin/users/users-page"));
const UserGroupsPage = lazyAdminPage(() => import("@/pages/admin/user-groups/user-groups-page"));
const AssetsPage = workspaceRoutePages.assets;
const LoginPage = lazy(() => import("@/pages/auth/login"));
const RegisterPage = lazy(() => import("@/pages/auth/register"));
const ForgotPasswordPage = lazy(() => import("@/pages/auth/forgot-password"));
const LegalPage = lazy(() => import("@/pages/legal"));
const CanvasPage = workspaceRoutePages.canvas;
const CanvasProjectPage = workspaceRoutePages.canvasProject;
const SharedCanvasPage = lazy(() => import("@/pages/canvas/shared"));
const ArkPortraitResultPage = lazy(() => import("@/pages/ark-portrait-result"));
const CreatePage = workspaceRoutePages.create;
const EcommercePage = workspaceRoutePages.ecommerce;
const ImageWorkbenchPage = workspaceRoutePages.imageWorkbench;
const MediaParsePage = workspaceRoutePages.mediaParse;
const VideoWorkbenchPage = workspaceRoutePages.videoWorkbench;
const CreativeToolPage = workspaceRoutePages.creativeTool;
const HomePage = workspaceRoutePages.home;
const StudioPage = workspaceRoutePages.studio;
const NotFound = lazy(() => import("@/pages/not-found"));
const SkillsPage = workspaceRoutePages.skills;
const SkillWorkbenchPage = workspaceRoutePages.skillWorkbench;
const PluginsPage = workspaceRoutePages.plugins;
const EagleLibraryPage = workspaceRoutePages.eagleLibrary;
const BridgePage = workspaceRoutePages.bridge;
const BridgePairPage = workspaceRoutePages.bridgePair;
const TasksPage = workspaceRoutePages.tasks;
const ProjectsPage = workspaceRoutePages.projects;
const ProjectDetailPage = workspaceRoutePages.projectDetail;
const ProjectCreatePage = workspaceRoutePages.projectCreate;
const LegacyProjectsPage = workspaceRoutePages.legacyProjects;
const LegacyProjectDetailPage = workspaceRoutePages.legacyProjectDetail;
const SettingsPage = workspaceRoutePages.settings;
const ReferralPage = workspaceRoutePages.referral;
const AdminReferralPage = lazyAdminPage(() => import("@/pages/admin/referral/referral-admin-page"));
const TestVoiceRecording = import.meta.env.DEV ? lazy(() => import("@/pages/test-voice-recording")) : null;
const PromptsPage = workspaceRoutePages.prompts;
const WalletPage = workspaceRoutePages.wallet;
const DramaListPage = workspaceRoutePages.dramaList;
const DramaCreatePage = workspaceRoutePages.dramaCreate;
const DramaStudioPage = workspaceRoutePages.dramaStudio;
const TeamsPage = lazy(() => import("@/pages/teams"));
const TeamWorkspacePage = lazy(() => import("@/pages/teams").then((module) => ({ default: module.TeamWorkspacePage })));
const TeamMembersPage = lazy(() => import("@/pages/teams/members").then((module) => ({ default: module.TeamMembersPane })));
const TeamWalletPage = lazy(() => import("@/pages/teams/wallet").then((module) => ({ default: module.TeamWalletPane })));

function deferred(element: ReactNode, _fallback?: ReactNode) {
    return element;
}

function fullScreenDeferred(element: ReactNode) {
    return <Suspense fallback={null}>{element}</Suspense>;
}

function AuthenticatedWorkspaceLayout() {
    const { pathname } = useLocation();
    const outlet = useOutlet();
    const allowAnonymous = isGuestWorkspacePath(pathname);
    const guardedOutlet = useMemo(() => <RequireAuth allowAnonymous={allowAnonymous}>{outlet}</RequireAuth>, [allowAnonymous, outlet]);
    const content = useDeferredValue(guardedOutlet);
    // Keep the current page interactive until the requested route's code is ready.
    return (
        <Suspense fallback={null}>
            <UserLayout>
                <Suspense fallback={/^\/pricing\/?$/.test(pathname) ? <div data-pricing-loading="" /> : null}>{content}</Suspense>
            </UserLayout>
        </Suspense>
    );
}

const sessionOptionalRoute = { sessionOptional: true };

function RootLayout() {
    const { pathname } = useLocation();
    const matches = useMatches();
    const sessionOptional = isGuestWorkspacePath(pathname) || matches.some(({ handle }) => handle === sessionOptionalRoute);
    const content = (
        <>
            <Outlet />
            <AuthDialogHost />
        </>
    );
    if (isIsolatedDevRepro(import.meta.env.DEV, pathname)) return content;
    return <AuthSessionHydrator sessionOptional={sessionOptional}>{content}</AuthSessionHydrator>;
}

/**
 * DEV 专用实验室路由。
 *
 * lazy(() => import(...)) 写在函数体内，而不是模块顶层常量：
 * 生产构建时 import.meta.env.DEV 被替换为 false，本函数随之不可达，
 * 摇树会连同其中的动态 import 一起删除，实验室代码不进入生产依赖图。
 * 若把 lazy 提到模块顶层，动态 import 会被静态分析成真实 chunk 并打进 dist。
 */
function devRoutes() {
    const FolderPreviewLab = lazy(() => import("@/pages/dev/folder-preview-lab"));
    const MembershipPreviewLab = lazy(() => import("@/pages/dev/membership-preview-lab"));
    const PrevisReproLab = lazy(() => import("@/pages/dev/previs-repro-lab"));
    const TestVoiceRecording = lazy(() => import("@/pages/test-voice-recording"));
    return [
        { path: "/dev/folders", element: fullScreenDeferred(<FolderPreviewLab />), errorElement: <RouteErrorPage /> },
        { path: "/dev/membership", element: fullScreenDeferred(<MembershipPreviewLab />), errorElement: <RouteErrorPage /> },
        { path: "/dev/previs-repro", element: fullScreenDeferred(<PrevisReproLab />), errorElement: <RouteErrorPage /> },
        { path: "/test-voice-recording", element: <RequireAuth>{fullScreenDeferred(<TestVoiceRecording />)}</RequireAuth>, errorElement: <RouteErrorPage /> },
    ];
}

const routes: RouteObject[] = [
    { path: "/privacy", handle: sessionOptionalRoute, element: fullScreenDeferred(<LegalPage kind="privacy" />), errorElement: <RouteErrorPage /> },
    { path: "/terms", handle: sessionOptionalRoute, element: fullScreenDeferred(<LegalPage kind="terms" />), errorElement: <RouteErrorPage /> },
    { path: "/legal/refund", handle: sessionOptionalRoute, element: fullScreenDeferred(<LegalPage kind="refund" />), errorElement: <RouteErrorPage /> },
    { path: "/legal/acceptable-use", handle: sessionOptionalRoute, element: fullScreenDeferred(<LegalPage kind="acceptable-use" />), errorElement: <RouteErrorPage /> },
    {
        handle: sessionOptionalRoute,
        element: fullScreenDeferred(<AuthScene />),
        errorElement: <RouteErrorPage />,
        children: [
            { path: "/login", element: fullScreenDeferred(<LoginPage />) },
            { path: "/register", element: fullScreenDeferred(<RegisterPage />) },
            { path: "/forgot-password", element: fullScreenDeferred(<ForgotPasswordPage />) },
        ],
    },
    { path: "/share/canvas/:token", handle: sessionOptionalRoute, element: fullScreenDeferred(<SharedCanvasPage />), errorElement: <RouteErrorPage /> },
    // H5 真人认证回跳页：多在未登录的手机上打开，不进入工作区登录守卫。
    { path: "/ark-portrait/result", handle: sessionOptionalRoute, element: fullScreenDeferred(<ArkPortraitResultPage />), errorElement: <RouteErrorPage /> },
    ...(import.meta.env.DEV ? devRoutes() : []),
    {
        element: <AuthenticatedWorkspaceLayout />,
        errorElement: <RouteErrorPage />,
        children: [
            { path: "/", element: deferred(<HomePage />, true) },
            { path: "/create", element: deferred(<CreatePage />) },
            { path: "/pricing", element: deferred(<MembershipPage />) },
            { path: "/blog", element: deferred(<GuidePage />) },
            { path: "/blog/:slug", element: deferred(<GuidePage />) },
            { path: "/help", element: deferred(<GuidePage />) },
            { path: "/about", element: deferred(<GuidePage />) },
            { path: "/changelog", element: deferred(<ChangelogPage />) },
            { path: "/toolbox", loader: startContentToolboxCatalog, element: deferred(<CreatorCatalog />) },
            { path: "/workbench", loader: startContentToolboxCatalog, element: deferred(<CreatorCatalog />) },
            { path: "/video-templates", loader: startVideoTemplateCatalog, element: deferred(<CreatorVideoTemplates />) },
            { path: "/video-templates/:templateId", loader: startVideoTemplateCatalog, element: deferred(<CreatorTemplateDetail />) },
            { path: "/ai-video-templates", loader: startVideoTemplateCatalog, element: deferred(<CreatorVideoTemplates />) },
            { path: "/ai-video-templates/:templateId", loader: startVideoTemplateCatalog, element: deferred(<CreatorTemplateDetail />) },
            { path: "/mcp", element: deferred(<CreatorAccessPage />) },
            { path: "/api-keys", element: <RequireAuth>{deferred(<CreatorByokPage />)}</RequireAuth> },
            { path: "/ecommerce", element: <RequireAuth>{deferred(<EcommercePage />)}</RequireAuth> },
            { path: "/toolbox/media-parse", element: <RequireAuth>{deferred(<MediaParsePage />)}</RequireAuth> },
            {
                path: "/toolbox/image",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="imageWorkbenchEnabled">{deferred(<ImageWorkbenchPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/toolbox/video",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="videoWorkbenchEnabled">{deferred(<VideoWorkbenchPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            { path: "/create/tools/:featureId", element: <RequireAuth>{deferred(<CreativeToolPage />)}</RequireAuth> },
            { path: "/home", element: deferred(<HomePage />, true) },
            { path: "/studio", element: <RequireAuth>{deferred(<StudioPage />)}</RequireAuth> },
            {
                path: "/tasks",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="taskCenterEnabled">{deferred(<TasksPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            { path: "/assets", element: <RequireAuth>{deferred(<AssetsPage />)}</RequireAuth> },
            {
                path: "/teams",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="teamsEnabled">{deferred(<TeamsPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/teams/:teamId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="teamsEnabled">{deferred(<TeamWorkspacePage />)}</RequireFeature>
                    </RequireAuth>
                ),
                children: [
                    { index: true, element: <Navigate to="canvas" replace /> },
                    { path: "canvas", element: deferred(<CanvasPage />) },
                    { path: "canvas/:id", element: deferred(<CanvasProjectPage />) },
                    { path: "assets", element: deferred(<AssetsPage />) },
                    { path: "create", element: <RequireFeature feature="creditsEnabled">{deferred(<CreatePage />)}</RequireFeature> },
                    { path: "members", element: deferred(<TeamMembersPage />) },
                    { path: "wallet", element: <RequireFeature feature="creditsEnabled">{deferred(<TeamWalletPage />)}</RequireFeature> },
                    { path: "*", element: deferred(<NotFound />) },
                ],
            },
            { path: "/skills", element: <RequireAuth>{deferred(<SkillsPage />)}</RequireAuth> },
            { path: "/skills/:skillId/edit", element: <RequireSkillAdmin>{deferred(<SkillWorkbenchPage />)}</RequireSkillAdmin> },
            { path: "/prompts", element: <RequireAuth>{deferred(<PromptsPage />)}</RequireAuth> },
            {
                path: "/plugins",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="pluginCenterEnabled">{deferred(<PluginsPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/plugins/eagle",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="pluginCenterEnabled">{deferred(<EagleLibraryPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/bridge",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="localBridgeEnabled">{deferred(<BridgePage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/bridge/pair",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="localBridgeEnabled">{deferred(<BridgePairPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/wallet",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="creditsEnabled">{deferred(<WalletPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/membership",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="creditsEnabled">{deferred(<MembershipPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            { path: "/settings", element: <RequireAuth>{deferred(<SettingsPage />)}</RequireAuth> },
            { path: "/my/works", element: <RequireAuth>{deferred(<MyWorksPage />)}</RequireAuth> },
            ...(TestVoiceRecording ? [{ path: "/test-voice-recording", element: <RequireAuth>{deferred(<TestVoiceRecording />)}</RequireAuth> }] : []),
            {
                path: "/projects",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<ProjectsPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/new",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<ProjectCreatePage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/legacy",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<LegacyProjectsPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/dramas",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<DramaListPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/dramas/new",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<DramaCreatePage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/:projectId/e/:episodeId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<ProjectDetailPage />, <StudioOpening />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/dramas/:projectId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<DramaStudioPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/dramas/:projectId/e/:episodeId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<DramaStudioPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/:projectId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<ProjectDetailPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/:projectId/:view",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<LegacyProjectDetailPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/:projectId/chapters/:chapterId",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<LegacyProjectDetailPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            {
                path: "/projects/:projectId/workflow/:unitId/:stage",
                element: (
                    <RequireAuth>
                        <RequireFeature feature="shortDramaEnabled">{deferred(<LegacyProjectDetailPage />)}</RequireFeature>
                    </RequireAuth>
                ),
            },
            { path: "/canvas", element: <RequireAuth>{deferred(<CanvasPage />)}</RequireAuth> },
            { path: "/referral", element: deferred(<ReferralPage />) },
            {
                path: "/membership-preview",
                element: <RequireAuth>{deferred(<AdminPage />)}</RequireAuth>,
                children: [{ index: true, element: <AdminMembershipPreviewPage /> }],
            },
            {
                path: "/canvas/:id",
                element: (
                    <RequireAuth>
                        <CanvasProjectPage />
                    </RequireAuth>
                ),
            },
            {
                path: "/admin",
                element: <RequireAuth>{deferred(<AdminPage />)}</RequireAuth>,
                children: [
                    { index: true, element: <AnalyticsPage /> },
                    { path: "traffic", element: <TrafficPage /> },
                    { path: "users", element: <UsersPage /> },
                    { path: "user-groups", element: <UserGroupsPage /> },
                    { path: "login-logs", element: <LoginLogsPage /> },
                    { path: "email-logs", element: <EmailLogsPage /> },
                    { path: "feedbacks", element: <AdminFeedbacksPage /> },
                    { path: "works", element: <AdminWorksPage /> },
                    { path: "channels", element: <ChannelsPage /> },
                    { path: "request-protocols", element: <RequestProtocolsPage /> },
                    // 关闭前台模型只影响用户端模型来源；后台仍可进入，便于开启前先配置。
                    { path: "models", element: <LogicalModelsPage /> },
                    { path: "ecommerce", element: <Navigate to="/admin/ecommerce/agent" replace /> },
                    { path: "ecommerce/agent", element: <EcommerceAgentConfigPage /> },
                    { path: "ecommerce/library", element: <EcommerceManagementPage /> },
                    { path: "ecommerce/library/skills", element: <EcommerceManagementPage /> },
                    { path: "ecommerce/library/categories", element: <EcommerceManagementPage /> },
                    // 旧地址：知识库、Skills、品类并入「知识与技能」，小夜设置并入「电商 Agent 配置」
                    { path: "ecommerce/skills", element: <Navigate to="/admin/ecommerce/library/skills" replace /> },
                    { path: "ecommerce/categories", element: <Navigate to="/admin/ecommerce/library/categories" replace /> },
                    { path: "ecommerce-knowledge", element: <Navigate to="/admin/ecommerce/library" replace /> },
                    { path: "ecommerce-skills", element: <Navigate to="/admin/ecommerce/library/skills" replace /> },
                    { path: "ecommerce-categories", element: <Navigate to="/admin/ecommerce/library/categories" replace /> },
                    { path: "plugins", element: <AdminPluginsPage /> },
                    { path: "official-assets", element: <AdminOfficialAssetsPage /> },
                    { path: "discover-canvases", element: <AdminDiscoverCanvasesPage /> },
                    { path: "official-asset-recommendations", element: <AdminOfficialAssetRecommendationsPage /> },
                    { path: "mcp", element: <AdminMCPPage /> },
                    { path: "workbench-tools", element: <WorkbenchToolsPage /> },
                    { path: "pose-library", element: <PoseLibraryAdminPage /> },
                    { path: "skills", element: <AdminSkillsPage /> },
                    { path: "skills/:skillId/edit", element: <AdminSkillWorkbenchPage /> },
                    { path: "skill-curation", element: <SkillCurationPage /> },
                    { path: "payments", element: <AdminPaymentsPage /> },
                    { path: "membership", element: <AdminMembershipPage /> },
                    { path: "prompt-templates", element: <StoryboardPromptsPage /> },
                    { path: "storyboard-prompts", element: <Navigate to="/admin/prompt-templates" replace /> },
                    { path: "announcements", element: <AnnouncementsPage /> },
                    { path: "banner-announcements", element: <BannerAnnouncementsPage /> },
                    { path: "agent-lessons", element: <AgentLessonsPage /> },
                    { path: "resources", element: <StorageResourcesPage /> },
                    { path: "credit-operations", element: <CreditOperationsPage /> },
                    { path: "redemption-codes", element: <AdminPaymentsPage /> },
                    { path: "referral", element: <AdminReferralPage /> },
                    { path: "logs", element: <LogsPage /> },
                    { path: "settings", element: <Navigate to="runtime-policy" replace /> },
                    { path: "settings/appearance", element: <AppearanceSettingsPage /> },
                    { path: "settings/drawing-engine", element: <DrawingEngineSettingsPage /> },
                    { path: "settings/concurrency", element: <Navigate to="/admin/settings/runtime-policy" replace /> },
                    { path: "settings/runtime-policy", element: <RuntimePolicySettingsPage /> },
                    { path: "settings/features", element: <FeatureAvailabilityPage /> },
                    { path: "settings/access", element: <AccessSettingsPage /> },
                    { path: "settings/sms", element: <SMSSettingsPage /> },
                    { path: "settings/email", element: <EmailSettingsPage /> },
                    { path: "settings/storage", element: <StorageSettingsPage /> },
                    { path: "settings/database-backup", element: <DatabaseBackupSettingsPage /> },
                    { path: "settings/ark-private-assets", element: <ArkPrivateAssetsSettingsPage /> },
                    { path: "settings/response-interception", element: <ResponseInterceptionSettingsPage /> },
                    { path: "settings/third-party", element: <ThirdPartySettingsPage /> },
                    { path: "settings/system-update", element: <SystemUpdatePage /> },
                    { path: "settings/system-performance", element: <SystemPerformancePage /> },
                    { path: "settings/libtv", element: <Navigate to="/admin/settings/third-party" replace /> },
                ],
            },
        ],
    },
    { path: "*", handle: sessionOptionalRoute, element: fullScreenDeferred(<NotFound />) },
];

export const router = createBrowserRouter([
    {
        element: <RootLayout />,
        children: routes,
        loader: ({ request }) => (teamIdFromPath(new URL(request.url).pathname) !== workspaceTeamId ? redirectDocument(request.url) : null),
        shouldRevalidate: ({ nextUrl }) => teamIdFromPath(nextUrl.pathname) !== workspaceTeamId,
    },
]);
