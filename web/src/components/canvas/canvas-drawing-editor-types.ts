import type { CanvasDrawingRenderDraft } from "@/lib/canvas/canvas-drawing-storage";

export type CanvasDrawingEditorHandle = {
    isInitialDocument: () => boolean;
    createSave: () => Promise<{
        snapshot: unknown;
        preview: Blob | null;
        render: CanvasDrawingRenderDraft | null;
    }>;
};

export type CanvasDrawingEditorProps = {
    snapshot: unknown;
    colorScheme: "light" | "dark";
    onReady: () => void;
};
