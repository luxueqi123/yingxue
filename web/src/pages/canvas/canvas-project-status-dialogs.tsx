import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

import { useEffect, useState } from "react";
import { Button, Modal } from "antd";

import { CanvasImagePreview } from "@/components/canvas/canvas-image-preview";
import type { GenerationTask } from "@/services/api/task-center";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import { VideoPlayer } from "@/components/video-player";
import { AppModal } from "@/components/ui/product/app-modal";
import { resolveMediaUrl } from "@/services/file-storage";
import { CanvasTaskDetails } from "./canvas-task-details";

type CanvasProjectStatusDialogsProps = {
    task: GenerationTask | null;
    onCloseTask: () => void;
    onCancelTask?: (task: GenerationTask) => void;
    superResolveNode: CanvasNodeData | null;
    onCloseSuperResolve: () => void;
    previewNode: CanvasNodeData | null;
    onClosePreview: () => void;
    clearConfirmOpen: boolean;
    onCancelClear: () => void;
    onConfirmClear: () => void;
};

export function CanvasProjectStatusDialogs({ task, superResolveNode, previewNode, clearConfirmOpen, onCloseTask, onCancelTask, onCloseSuperResolve, onClosePreview, onCancelClear, onConfirmClear }: CanvasProjectStatusDialogsProps) {
    const { t } = useInterfaceTranslation();
    return (
        <>
            {task ? <CanvasTaskDetails key={task.id} initialTask={task} onCancel={onCancelTask} onClose={onCloseTask} /> : null}

            <Modal title={t("canvasUi.aiUpscale")} open={Boolean(superResolveNode?.metadata?.content)} centered footer={null} onCancel={onCloseSuperResolve}>
                <div className="py-8 text-center text-base font-medium">{t("canvasUi.notImplemented")}</div>
            </Modal>

            <AppModal
                title={t("canvasUi.videoPreview")}
                open={Boolean(previewNode?.type === CanvasNodeType.Video && (previewNode.metadata?.content || previewNode.metadata?.storageKey))}
                centered
                onCancel={onClosePreview}
                footer={null}
                width="min(1200px, calc(100vw - 32px))"
                flush
                styles={{ body: { display: "flex", justifyContent: "center", alignItems: "center", maxHeight: "84vh", overflow: "hidden", background: "var(--workspace-canvas-deep)" } }}
            >
                {previewNode?.type === CanvasNodeType.Video && (previewNode.metadata?.content || previewNode.metadata?.storageKey) ? <ResolvedCanvasVideoPreview node={previewNode} /> : null}
            </AppModal>

            {previewNode?.type === CanvasNodeType.Image && (previewNode.metadata?.content || previewNode.metadata?.storageKey) ? (
                <CanvasImagePreview src={previewNode.metadata.content} storageKey={previewNode.metadata.storageKey} alt={previewNode.title || "图片"} onClose={onClosePreview} />
            ) : null}

            <Modal
                title={t("canvasUi.clearCanvasConfirm")}
                open={clearConfirmOpen}
                centered
                onCancel={onCancelClear}
                footer={
                    <>
                        <Button onClick={onCancelClear}>{t("timelineCancel")}</Button>
                        <Button danger type="primary" onClick={onConfirmClear}>
                            {t("canvasHistoryClear")}
                        </Button>
                    </>
                }
            >
                <p className="text-sm opacity-60">{t("canvasUi.clearCanvasWarning")}</p>
            </Modal>
        </>
    );
}

function ResolvedCanvasVideoPreview({ node }: { node: CanvasNodeData }) {
    const { t } = useInterfaceTranslation();
    const [src, setSrc] = useState(node.metadata?.storageKey ? "" : node.metadata?.content || "");
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setSrc(node.metadata?.storageKey ? "" : node.metadata?.content || "");
        setFailed(false);
        void resolveMediaUrl(node.metadata?.storageKey, node.metadata?.content || "")
            .then((url) => {
                if (!cancelled) {
                    setSrc(url);
                    setFailed(!url);
                }
            })
            .catch(() => {
                if (!cancelled) setFailed(true);
            });
        return () => {
            cancelled = true;
        };
    }, [node.metadata?.content, node.metadata?.storageKey]);

    if (failed) return <div className="grid min-h-72 w-full place-items-center text-sm text-white/55">{t("canvasUi.videoUrlFailed")}</div>;
    if (!src) return <div className="grid min-h-72 w-full place-items-center text-sm text-white/55">{t("canvasUi.loadingVideo")}</div>;
    return <VideoPlayer src={src} mimeType={node.metadata?.mimeType} title={node.title || t("canvasUi.videoPreview")} hasAudio={typeof node.metadata?.hasAudio === "boolean" ? node.metadata.hasAudio : undefined} className="max-h-[84vh] max-w-full bg-black" />;
}
