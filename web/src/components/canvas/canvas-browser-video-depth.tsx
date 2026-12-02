import { Button } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/product/app-modal";
import type { CanvasNodeData } from "@/types/canvas";
import type { DepthProgress } from "@/services/browser-video-depth";

export function CanvasBrowserVideoDepth({ node, switcher, onClose, onSave }: { node: CanvasNodeData; switcher: ReactNode; onClose: () => void; onSave: (blob: Blob) => Promise<void> }) {
    const { t } = useTranslation();
    const running = useRef<AbortController | null>(null);
    const [step, setStep] = useState<DepthProgress | null>(null);
    const [error, setError] = useState("");
    const [result, setResult] = useState<{ blob: Blob; url: string }>();
    const [saving, setSaving] = useState(false);
    useEffect(() => () => running.current?.abort(), []);
    useEffect(
        () => () => {
            if (result) URL.revokeObjectURL(result.url);
        },
        [result],
    );

    const start = async () => {
        if (running.current) return;
        const controller = new AbortController();
        running.current = controller;
        setError("");
        setStep({ phase: "loading", done: 0, total: 0 });
        try {
            const { captureNodeDepth } = await import("@/services/browser-video-depth");
            controller.signal.throwIfAborted();
            const blob = await captureNodeDepth(
                node,
                (next) => {
                    if (!controller.signal.aborted) setStep(next);
                },
                controller.signal,
            );
            controller.signal.throwIfAborted();
            setResult({ blob, url: URL.createObjectURL(blob) });
        } catch (err) {
            if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
        } finally {
            running.current = null;
            if (!controller.signal.aborted) setStep(null);
        }
    };
    const save = async () => {
        if (!result || saving) return;
        setSaving(true);
        setError("");
        try {
            await onSave(result.blob);
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setSaving(false);
        }
    };
    return (
        <AppModal
            open
            centered
            width={520}
            title={t("browserDepth.title")}
            onCancel={() => {
                if (!saving) {
                    running.current?.abort();
                    onClose();
                }
            }}
            okText={t(result ? "browserDepth.save" : "browserDepth.start")}
            okButtonProps={{ disabled: Boolean(step), loading: saving }}
            onOk={() => (result ? void save() : void start())}
        >
            {!step && !result && switcher}
            {!step && !result && <p className="text-sm">Depth Anything V2 Small · 27 MB · 12 fps · MP4</p>}
            {step && (
                <div role="status" className="space-y-2">
                    <span>
                        {t("browserDepth." + step.phase)} {step.total > 0 ? `${step.done}/${step.total}` : ""}
                    </span>
                    <progress className="block w-full" value={step.total ? step.done : undefined} max={step.total || undefined} />
                </div>
            )}
            {result && (
                <div className="space-y-3">
                    <video src={result.url} controls playsInline className="w-full rounded-lg" />
                    <Button href={result.url} download={`${node.title || "video"}-depth.mp4`}>
                        {t("browserDepth.download")}
                    </Button>
                </div>
            )}
            {error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                    {error}
                </p>
            )}
        </AppModal>
    );
}
