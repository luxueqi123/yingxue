import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { nanoid } from "nanoid";
import { WorkspaceErrorState } from "@/components/layout/workspace-state";
import { workspaceBackTarget } from "@/lib/workspace-navigation";
import { workspacePath } from "@/lib/workspace-routes";
import { initialCanvasViewport } from "@/lib/canvas/canvas-viewport";
import { createToolboxWorkflow } from "@/lib/canvas/toolbox-workflow";
import { getToolboxWorkflow } from "@/services/api/workbench";
import { saveRemoteUserDataNow } from "@/services/user-data-sync";
import { useCanvasStore, flushCanvasStorePersistence } from "@/stores/canvas/use-canvas-store";
import { useUserStore } from "@/stores/use-user-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

export default function ToolboxCanvasEntry() {
    const { t } = useInterfaceTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [params] = useSearchParams();
    const toolId = params.get("tool");
    const presetId = params.get("preset");
    const kind = params.get("kind");
    const userId = useUserStore((state) => state.user?.id);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projectId = location.state?.toolboxCanvasId;
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState("");
    useEffect(() => {
        if (!userId || !hydrated) return;
        if (typeof projectId !== "string") {
            // Keep the same project identity on reload, retry and React's effect replay.
            void navigate(location.pathname + location.search, { replace: true, state: { ...location.state, toolboxCanvasId: nanoid() } });
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        setError("");
        async function open() {
            if (!toolId || !presetId || (kind !== "image" && kind !== "video")) throw new Error("工具箱链接缺少工具或预设。");
            const store = useCanvasStore.getState();
            if (!store.openProject(projectId)) {
                const tool = await getToolboxWorkflow(toolId, kind, signal);
                signal.throwIfAborted();
                if (useUserStore.getState().user?.id !== userId) return;
                const graph = createToolboxWorkflow(tool, presetId, kind);
                const viewport = initialCanvasViewport(graph.nodes, { width: window.innerWidth, height: window.innerHeight });
                store.createDraftProject(graph.title, projectId);
                store.updateProject(projectId, { ...graph, viewport });
            }
            await flushCanvasStorePersistence();
            signal.throwIfAborted();
            await saveRemoteUserDataNow(projectId);
            signal.throwIfAborted();
            const back = workspaceBackTarget(location.state, "/toolbox");
            await navigate(workspacePath(`/canvas/${projectId}`), { replace: true, state: { returnTo: back.to, returnState: back.state } });
        }
        void open().catch((cause: unknown) => {
            if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
        });
        return () => controller.abort();
    }, [userId, hydrated, projectId, toolId, presetId, kind, attempt, location, navigate]);
    if (error) return <WorkspaceErrorState description={error} onRetry={() => setAttempt((n) => n + 1)} />;
    return <main className="h-full bg-background" aria-busy="true" aria-label={t("canvasLibraryOpeningPage")} />;
}
