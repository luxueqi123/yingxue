import { describe, expect, test } from "bun:test";
import { buildNodeGenerationContext } from "../src/components/canvas/canvas-node-generation";
import { createToolboxWorkflow } from "../src/lib/canvas/toolbox-workflow";
import { validateNativeGenerationInputs } from "../src/lib/canvas/native-generation-inputs";
import type { ToolboxWorkflow } from "../src/services/api/workbench";
import { CanvasNodeType } from "../src/types/canvas";

const tool: ToolboxWorkflow = {
    id: "scene",
    name: "角色走近回身",
    kind: "video",
    presets: [{ id: "motion", name: "表演", promptTemplate: "演员走近镜头再回头。" }],
    inputContract: {
        promptRequired: true,
        minTextReferences: 0,
        slots: [
            { key: "main", name: "角色照", mediaTypes: ["image"], minCount: 1, maxCount: 2, required: true },
            { key: "scene", name: "背景", mediaTypes: ["image"], minCount: 0, maxCount: 1, required: false },
        ],
    },
};

describe("content toolbox to native canvas", () => {
    test("connects editable preset, required and optional media to the video generator", () => {
        const { nodes, connections } = createToolboxWorkflow(tool, "motion", "video");
        const output = nodes.at(-1)!;
        expect(output.type).toBe(CanvasNodeType.Video);
        expect(nodes.slice(0, -1).map((n) => n.title)).toEqual(["表演", "角色照", "背景"]);
        expect(connections.map((edge) => edge.toNodeId)).toEqual(nodes.slice(0, -1).map(() => output.id));
        const empty = buildNodeGenerationContext(output.id, nodes, connections, "", []);
        expect(empty.prompt).toContain("演员走近镜头再回头。");
        expect(validateNativeGenerationInputs(output.metadata?.generationInputRequirements, empty)).toContain("图片至少需要 1 个");
        const edited = nodes.map((node, index) => (index === 1 ? { ...node, metadata: { content: "data:image/png;base64,iVBORw0KGgo=" } } : index === 0 ? { ...node, metadata: { content: "演员轻轻侧身。" } } : node));
        const ready = buildNodeGenerationContext(output.id, edited, connections, "", []);
        expect(ready.prompt).toContain("演员轻轻侧身。");
        expect(ready.prompt).not.toContain("演员走近镜头再回头。");
        expect(ready.imageCount).toBe(1);
        expect(validateNativeGenerationInputs(output.metadata?.generationInputRequirements, ready)).toBeUndefined();
    });

    test("uses the selected preset and makes an executable image graph without reference slots", () => {
        const image: ToolboxWorkflow = { ...tool, kind: "image", inputContract: { promptRequired: true, minTextReferences: 0, slots: [] } };
        const { nodes, connections } = createToolboxWorkflow(image, "motion", "image");
        expect(nodes.map((node) => node.type)).toEqual([CanvasNodeType.Text, CanvasNodeType.Image]);
        expect(connections).toHaveLength(1);
        expect(() => createToolboxWorkflow(image, "removed", "image")).toThrow();
        expect(() => createToolboxWorkflow(image, "motion", "video")).toThrow();
    });
});
