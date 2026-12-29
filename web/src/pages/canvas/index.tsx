import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { workspaceBackTarget } from "@/lib/workspace-navigation";
import { canvasToolLabels, readCanvasToolLaunch } from "@/lib/canvas/canvas-tool-launch";
import { App, Button, Dropdown, Modal } from "antd";
import { Select } from "@/components/ui/base/select";
import { ArrowDownAZ, Clock3, Download, FileUp, History, ListFilter, LoaderCircle, MoreHorizontal, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { ListSearchInput } from "@/components/ui/base/list-search-input";

import { CollectionGrid, PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { CollectionToolbar } from "@/components/layout/collection-toolbar";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceState } from "@/components/layout/workspace-state";

import { CanvasFolderCard } from "@/components/canvas/canvas-folder-card";
import { CanvasHistoryDrawer } from "@/components/canvas/canvas-history-drawer";
import { CanvasNodeType } from "@/types/canvas";
import { canvasDraftNavigationState, useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@/stores/canvas/use-canvas-ui-store";
import { useCanvasTransferStore } from "@/stores/canvas/use-canvas-transfer-store";
import { useCanvasExport } from "@/components/canvas/use-canvas-export";
import { loadCanvasProjectForEditing, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { listRemoteCanvasProjectsPage, type CanvasLibrarySummary } from "@/services/api/user-data";
import { useUserStore } from "@/stores/use-user-store";
import { listProjects } from "@/services/api/projects";
import { loadCanvasProjectPage } from "@/lib/workspace-route-modules";
import { CanvasSyncDraftMenu } from "./canvas-sync-status";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { trackSiteTrafficAction } from "@/services/site-traffic";
import ToolboxCanvasEntry from "./toolbox-canvas-entry";

const CanvasDeleteProjectsDialog = lazy(() => import("@/components/canvas/canvas-delete-projects-dialog").then((module) => ({ default: module.CanvasDeleteProjectsDialog })));

export default function CanvasPage() {
    const [params] = useSearchParams();
    if (params.get("mode") === "new" && (params.has("preset") || params.has("kind") || (params.has("tool") && !readCanvasToolLaunch(params)))) return <ToolboxCanvasEntry />;
    return <CanvasLibrary />;
}

function CanvasLibrary() {
    const { message } = App.useApp();
    const { t } = useInterfaceTranslation();
    const { exporting, exportProjects, canTransfer, transferHint } = useCanvasExport();
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const autoOpenRef = useRef(false);
    const [keyword, setKeyword] = useState("");
    const [sort, setSort] = useState<"updated" | "name" | "nodes">("updated");
    const [projectFilter, setProjectFilter] = useState("all");
    const loadMoreRef = useRef<HTMLDivElement>(null);
    const [loadedProjectCount, setLoadedProjectCount] = useState(50);
    const [openingProjectId, setOpeningProjectId] = useState("");
    const openingProjectIdRef = useRef("");
    const [creating, setCreating] = useState(false);
    const creatingRef = useRef(false);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const localProjects = useCanvasStore((state) => state.projects);
    const userId = useUserStore((state) => state.user?.id);
    const sessionHydrated = useUserStore((state) => state.hydrated);
    const [debouncedKeyword, setDebouncedKeyword] = useState("");
    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedKeyword(keyword.trim()), 250);
        return () => window.clearTimeout(timer);
    }, [keyword]);
    const libraryQuery = useInfiniteQuery({
        queryKey: ["canvas-library", userId, projectFilter, sort, debouncedKeyword],
        queryFn: ({ pageParam, signal }) => listRemoteCanvasProjectsPage({ page: pageParam, pageSize: 40, projectId: projectFilter, sort, query: debouncedKeyword, signal }),
        initialPageParam: 1,
        getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
        placeholderData: (previousData, previousQuery) => (sessionHydrated && previousQuery?.queryKey[1] === userId ? keepPreviousData(previousData) : undefined),
        staleTime: 60_000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        enabled: Boolean(userId) && sessionHydrated,
    });
    const localSummaries = useMemo<CanvasLibrarySummary[]>(() => {
        const list = localProjects.map((project) => ({
            ...project,
            nodeCount: project.nodes.length,
            previewNodes: project.nodes.filter((node) => node.type === CanvasNodeType.Image || node.type === CanvasNodeType.Video).slice(0, 4),
        }));
        list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return list;
    }, [localProjects]);
    const projects = useMemo<CanvasLibrarySummary[]>(() => {
        // 登录后的列表由服务端筛选和分页，本机缓存不能冒充查询结果。
        if (userId) return sessionHydrated ? (libraryQuery.data?.pages.flatMap((page) => page.projects) ?? []) : [];
        return sessionHydrated && hydrated ? localSummaries : [];
    }, [libraryQuery.data, localSummaries, userId, sessionHydrated, hydrated]);
    const totalProjects = userId ? (libraryQuery.data?.pages[0]?.total ?? 0) : projects.length;
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const deleteDialogOpen = useCanvasUiStore((state) => state.deleteProjectIds.length > 0);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const updateProject = useCanvasStore((state) => state.updateProject);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [associationOpen, setAssociationOpen] = useState(false);
    const [associationProjectId, setAssociationProjectId] = useState("");
    const projectQuery = useQuery({ queryKey: ["projects"], queryFn: () => listProjects(), enabled: !workspaceTeamId });

    const mode = searchParams.get("mode");
    const agentMode = mode === "new" || mode === "recent" || mode === "choose";
    const handoffMode = mode === "handoff";
    const launchTool = readCanvasToolLaunch(searchParams);
    const forwardedQuery = agentMode || handoffMode || launchTool || searchParams.get("agent") === "1" ? `?${searchParams.toString()}` : "";
    const preloadProject = useCallback(() => {
        void loadCanvasProjectPage().catch(() => undefined);
    }, []);
    const enterProject = useCallback(
        (id: string) => {
            if (openingProjectIdRef.current) return;
            openingProjectIdRef.current = id;
            setOpeningProjectId(id);
            preloadProject();
            const back = agentMode || handoffMode ? workspaceBackTarget(location.state, "/canvas") : { to: location.pathname + location.search + location.hash, state: location.state };
            window.requestAnimationFrame(() => navigate(workspacePath(`/canvas/${id}${forwardedQuery}`), { replace: handoffMode, state: { ...canvasDraftNavigationState(id), returnTo: back.to, returnState: back.state } }));
        },
        [agentMode, handoffMode, forwardedQuery, navigate, preloadProject, location],
    );
    const createAndEnter = () => {
        trackSiteTrafficAction("new_canvas");
        const id = useCanvasStore.getState().createDraftProject(`自由画布 ${projects.length + 1}`);
        enterProject(id);
    };
    const filteredProjects = useMemo(() => {
        if (userId) return projects;
        const query = keyword.trim().toLowerCase();
        const scoped = projects.filter((project) => projectFilter === "all" || (projectFilter === "independent" ? !project.projectId : project.projectId === projectFilter));
        const values = query ? scoped.filter((project) => project.title.toLowerCase().includes(query)) : [...scoped];
        values.sort((a, b) => (sort === "name" ? a.title.localeCompare(b.title, "zh-CN") : sort === "nodes" ? b.nodeCount - a.nodeCount : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
        return values;
    }, [keyword, projectFilter, projects, sort, userId]);
    const projectNames = useMemo(() => new Map((projectQuery.data?.projects || []).map(({ project }) => [project.id, project.name])), [projectQuery.data]);
    const visibleProjects = userId ? filteredProjects : filteredProjects.slice(0, loadedProjectCount);
    const hasRenderableProjects = visibleProjects.length > 0;
    const hasMore = userId ? libraryQuery.hasNextPage : visibleProjects.length < filteredProjects.length;
    const selectedProjects = projects.filter((project) => selectedIds.includes(project.id));
    const projectFilterLabel = projectFilter === "all" ? t("canvasLibraryAll") : projectFilter === "independent" ? t("canvasLibraryIndependent") : projectNames.get(projectFilter) || t("canvasLibraryProjectCanvas");
    const sortLabel = sort === "name" ? t("canvasLibrarySortName") : sort === "nodes" ? t("canvasLibrarySortNodes") : t("canvasLibrarySortUpdated");
    const projectFilterItems = useMemo(
        () => [
            { key: "all", label: t("canvasLibraryAll") },
            { key: "independent", label: t("canvasLibraryIndependent") },
            ...(projectQuery.data?.projects || []).map(({ project }) => ({
                key: project.id,
                label: (
                    <span className="block max-w-56 truncate" title={project.name}>
                        {project.name}
                    </span>
                ),
            })),
        ],
        [projectQuery.data, t],
    );
    const sortItems = [
        { key: "updated", label: t("canvasLibrarySortUpdated"), icon: <Clock3 className="size-3.5" /> },
        { key: "name", label: t("canvasLibrarySortName"), icon: <ArrowDownAZ className="size-3.5" /> },
        { key: "nodes", label: t("canvasLibrarySortNodeCount"), icon: <ListFilter className="size-3.5" /> },
    ];
    useEffect(() => {
        setLoadedProjectCount(50);
    }, [keyword, projectFilter, sort]);
    useEffect(() => {
        const node = loadMoreRef.current;
        if (!node || !hasMore) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return;
                if (userId) {
                    if (!libraryQuery.isFetchingNextPage && !libraryQuery.isFetchNextPageError) void libraryQuery.fetchNextPage();
                } else setLoadedProjectCount((count) => Math.min(count + 50, filteredProjects.length));
            },
            { rootMargin: "600px" },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [filteredProjects.length, visibleProjects.length, hasMore, userId, libraryQuery.fetchNextPage, libraryQuery.isFetchingNextPage, libraryQuery.isFetchNextPageError]);
    const associateSelected = async (nextProjectId = associationProjectId) => {
        const projectId = nextProjectId || undefined;
        try {
            for (const id of selectedIds) await loadCanvasProjectForEditing(id);
            selectedIds.forEach((id) => updateProject(id, { projectId }));
            await saveRemoteUserDataNow();
            message.success(projectId ? "已加入项目" : "已移出项目，画布仍保留");
            setAssociationOpen(false);
        } catch (error) {
            message.error(error instanceof Error ? `画布关系保存失败：${error.message}` : "画布关系保存失败");
        }
    };
    const exportSelected = async () => {
        await exportProjects(async () => {
            const selected = [];
            for (const id of selectedIds) {
                const project = await loadCanvasProjectForEditing(id);
                if (!project) throw new Error("画布不存在，无法导出");
                selected.push(project);
            }
            return selected;
        }, `${brandName}画布-${selectedIds.length}个画布`);
    };

    useEffect(() => {
        if (!hydrated || !sessionHydrated || (userId && !libraryQuery.isSuccess) || autoOpenRef.current || (mode !== "new" && mode !== "recent" && mode !== "handoff")) return;
        autoOpenRef.current = true;
        if (mode === "recent" && projects[0]?.id) {
            enterProject(projects[0].id);
            return;
        }
        const id = useCanvasStore.getState().createDraftProject(`自由画布 ${projects.length + 1}`);
        enterProject(id);
    }, [hydrated, message, mode, projects, sessionHydrated, userId, libraryQuery.isSuccess]);

    if (hydrated && !libraryQuery.isError && (mode === "new" || mode === "recent" || mode === "handoff")) return <main className="h-full bg-background" aria-busy="true" aria-label={t("canvasLibraryOpeningPage")} />;

    return (
        <WorkspacePage className="studio-collection-page">
            <div className="studio-band">
                <PageHeader
                    title={t("myCanvas")}
                    description={launchTool ? t("canvasLibraryLaunch", { tool: canvasToolLabels[launchTool] }) : undefined}
                    meta={!userId || libraryQuery.data ? <span className="app-projects-header-meta">{t("canvasLibraryCount", { count: totalProjects })}</span> : undefined}
                    actions={
                        <div className="collection-header-actions">
                            <CanvasSyncDraftMenu />
                            <Button type="primary" disabled={!hydrated || creating} loading={creating} icon={<Plus />} onClick={createAndEnter}>
                                {t("canvasLibraryNew")}
                            </Button>
                            {projects.length ? (
                                <Dropdown
                                    menu={{
                                        classNames: { root: "canvas-library-actions-menu", item: "canvas-library-actions-menu-item" },
                                        items: [{ key: "delete-loaded", danger: true, icon: <Trash2 className="size-3.5" />, label: t("canvasLibraryDeleteLoaded"), onClick: () => setDeleteIds(projects.map((project) => project.id)) }],
                                    }}
                                    openClassName="is-open"
                                    placement="bottomRight"
                                    trigger={["click"]}
                                >
                                    <Button type="text" aria-label={t("canvasLibraryActions")} title={t("canvasLibraryMore")} icon={<MoreHorizontal />} />
                                </Dropdown>
                            ) : null}
                            <Button disabled={!hydrated || !canTransfer} title={transferHint} icon={<FileUp />} onClick={() => useCanvasTransferStore.getState().openImport({})}>
                                {t("canvasLibraryImport")}
                            </Button>
                        </div>
                    }
                />

                <CollectionToolbar
                    label={t("canvasLibraryToolbar")}
                    active={Boolean(keyword || projectFilter !== "all" || sort !== "updated")}
                    onReset={() => {
                        setKeyword("");
                        setProjectFilter("all");
                        setSort("updated");
                    }}
                    trailing={
                        <Button type="text" icon={<History />} onClick={() => setHistoryOpen(true)}>
                            {t("canvasLibraryHistory")}
                        </Button>
                    }
                >
                    <ListSearchInput value={keyword} placeholder={t("canvasLibrarySearch")} aria-label={t("canvasLibrarySearch")} onValueChange={setKeyword} />
                    {!workspaceTeamId && (
                        <Dropdown trigger={["click"]} placement="bottomLeft" menu={{ items: projectFilterItems, selectedKeys: [projectFilter], onClick: ({ key }) => setProjectFilter(String(key)) }}>
                            <Button icon={<SlidersHorizontal />} aria-label={t("canvasLibraryFilter")} className="min-w-0 max-w-full" title={projectFilterLabel}>
                                <span className="max-w-48 truncate">{projectFilterLabel}</span>
                            </Button>
                        </Dropdown>
                    )}
                    <Dropdown trigger={["click"]} placement="bottomLeft" menu={{ items: sortItems, selectedKeys: [sort], onClick: ({ key }) => setSort(key as typeof sort) }}>
                        <Button icon={sort === "updated" ? <Clock3 /> : sort === "name" ? <ArrowDownAZ /> : <ListFilter />} aria-label={t("canvasLibrarySort")}>
                            {sortLabel}
                        </Button>
                    </Dropdown>
                </CollectionToolbar>
            </div>

            <div className="collection-content">
                {selectedIds.length ? (
                    <div className="collection-selection-bar" role="group" aria-label="批量操作">
                        <strong className="mr-auto font-medium tabular-nums" aria-live="polite">
                                {t("canvasLibrarySelected", { count: selectedIds.length })}
                        </strong>
                        {!workspaceTeamId && (
                            <Button
                                size="small"
                                disabled={!hydrated || projectQuery.isLoading}
                                onClick={() => {
                                    setAssociationProjectId(selectedProjects[0]?.projectId || "");
                                    setAssociationOpen(true);
                                }}
                            >
                                {t("canvasLibraryAssociate")}
                            </Button>
                        )}
                        {selectedProjects.some((project) => project.projectId) ? (
                            <Button
                                size="small"
                                disabled={!hydrated}
                                onClick={() => {
                                    setAssociationProjectId("");
                                    void associateSelected("");
                                }}
                            >
                                {t("canvasLibraryDissociate")}
                            </Button>
                        ) : null}
                        <Button size="small" disabled={!hydrated || !canTransfer} title={transferHint} loading={exporting} icon={<Download className="size-3.5" />} onClick={() => void exportSelected()}>
                            {t("canvasLibraryExport")}
                        </Button>
                        <Button size="small" danger disabled={!hydrated} onClick={() => setDeleteIds(selectedIds)}>
                            {t("canvasLibraryDelete")}
                        </Button>
                    </div>
                ) : null}

                {userId && libraryQuery.isError && !hasRenderableProjects ? (
                    <WorkspaceErrorState compact title="画布列表读取失败" description={libraryQuery.error instanceof Error ? libraryQuery.error.message : "请检查网络后重试。"} actionLabel="重试" onRetry={() => void libraryQuery.refetch()} />
                ) : !hydrated || (userId && libraryQuery.isPending && !hasRenderableProjects) ? (
                    <WorkspaceLoadingState quiet />
                ) : visibleProjects.length ? (
                    <>
                        <CollectionGrid className={`canvas-collection-grid${libraryQuery.isFetching && !libraryQuery.isPlaceholderData ? " is-stale" : ""}`}>
                            {visibleProjects.map((project) => (
                                <CanvasFolderCard
                                    key={project.id}
                                    project={project}
                                    projectName={project.projectId ? projectNames.get(project.projectId) || "未同步项目" : undefined}
                                    onClick={() => enterProject(project.id)}
                                    onPrefetch={preloadProject}
                                    opening={openingProjectId === project.id}
                                />
                            ))}
                        </CollectionGrid>
                        {libraryQuery.isError ? (
                            <p role="status" className="mt-3 text-center text-xs text-foreground/55">
                                {libraryQuery.error instanceof Error ? libraryQuery.error.message : "正在显示上次缓存的画布列表"}
                            </p>
                        ) : null}
                    </>
                        ) : keyword || projectFilter !== "all" ? (
                            <WorkspaceState compact icon="canvas" title={t("canvasLibraryNoMatch")} description={t("canvasLibraryNoMatchHint")} />
                ) : (
                    <div className="collection-first-use">
                        <WorkspaceState
                            compact
                            icon="canvas"
                            title="让第一个想法落在画布上"
                            description="放入角色设定和镜头参考，连接节点，整理成一组分镜。"
                            action={
                                <Button type="primary" icon={<Plus />} disabled={!hydrated} title={hydrated ? undefined : "正在恢复本地画布，完成后可新建"} onClick={createAndEnter}>
                                    新建画布
                                </Button>
                            }
                        />
                        <div className="collection-first-use-media">
                            <img src="/skill-covers/workbench-flow.webp" alt="画布编排示例，角色三视图与镜头参考通过节点连线组合" width="640" height="360" decoding="async" />
                        </div>
                    </div>
                )}
                {hydrated && visibleProjects.length ? (
                    <div ref={loadMoreRef} className="library-load-more" aria-live="polite">
                        {libraryQuery.isFetchNextPageError ? (
                            <Button onClick={() => void libraryQuery.fetchNextPage()}>{t("canvasLibraryLoadFailed")}</Button>
                        ) : hasMore ? (
                            t("canvasLibraryLoadMore")
                        ) : (
                            t("canvasLibraryLoaded", { count: filteredProjects.length })
                        )}
                    </div>
                ) : null}
            </div>

            <Modal
                title={t("canvasLibraryAssociate")}
                open={associationOpen}
                okText={t("canvasLibrarySaveAssociation")}
                cancelText={t("canvasLibraryCancel")}
                okButtonProps={{ disabled: !associationProjectId, loading: projectQuery.isFetching }}
                onCancel={() => setAssociationOpen(false)}
                onOk={() => void associateSelected()}
            >
                <p className="mb-3 text-sm text-foreground/60">{t("canvasLibraryAssociationHint")}</p>
                <Select
                    className="w-full"
                    value={associationProjectId || undefined}
                    placeholder={t("canvasLibrarySelectProject")}
                    options={(projectQuery.data?.projects || []).map((item) => ({ label: item.project.name, value: item.project.id }))}
                    onChange={setAssociationProjectId}
                />
            </Modal>
            <CanvasHistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} />
            {deleteDialogOpen ? (
                <Suspense fallback={null}>
                    <CanvasDeleteProjectsDialog />
                </Suspense>
            ) : null}
        </WorkspacePage>
    );
}
