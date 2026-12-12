import { describe, expect, it } from "bun:test";

import { drawingEngineForNode } from "../src/lib/canvas/canvas-drawing-engine";
import { currentImportedDrawing, localDrawingMetadata, summarizeCanvasDrawing } from "../src/lib/canvas/canvas-drawing-storage";

describe("canvas drawing engines", () => {
    it("does not reuse imported strokes or derived media after a local edit", () => {
        const drawingDocument = { version: 2, engine: "excalidraw", revision: 1, updatedAt: "before", snapshot: { elements: [] }, shapeCount: 0, pageCount: 1, previewStorageKey: "resource:preview" } as const;
        const imported = { drawingId: "drawing", drawingDocument, drawingPreviewStorageKey: "resource:preview", drawingPreviewUrl: "/preview" };
        expect(currentImportedDrawing(imported)).toBe(drawingDocument);
        expect(currentImportedDrawing({ ...imported, drawingRevision: 1 })).toBe(drawingDocument);
        expect(currentImportedDrawing({ ...imported, drawingRevision: 2 })).toBeNull();
        const edited = localDrawingMetadata(imported, { ...drawingDocument, revision: 2, updatedAt: "after", shapeCount: 1 });
        expect(edited).toMatchObject({ drawingId: "drawing", drawingRevision: 2, drawingUpdatedAt: "after", drawingShapeCount: 1 });
        expect(edited.drawingDocument).toBeUndefined();
        expect(edited.drawingPreviewStorageKey).toBeUndefined();
        expect(edited.drawingPreviewUrl).toBeUndefined();
    });

    it("treats drawings without an engine as legacy tldraw documents", () => {
        expect(drawingEngineForNode({ metadata: {} } as never)).toBe("tldraw");
        expect(drawingEngineForNode({ metadata: { drawingEngine: "excalidraw" } } as never)).toBe("excalidraw");
    });

    it("summarizes Excalidraw elements without deleted records", () => {
        expect(summarizeCanvasDrawing("excalidraw", {
            elements: [{ id: "visible", isDeleted: false }, { id: "deleted", isDeleted: true }],
        })).toEqual({ shapeCount: 1, pageCount: 1 });
    });

    it("keeps the legacy tldraw snapshot summary", () => {
        expect(summarizeCanvasDrawing("tldraw", {
            store: { "page:1": { typeName: "page" }, "shape:1": { typeName: "shape" } },
        })).toEqual({ shapeCount: 1, pageCount: 1 });
    });
});
