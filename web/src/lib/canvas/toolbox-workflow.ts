import type { ToolboxWorkflow, WorkbenchKind } from "@/services/api/workbench";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type CanvasNodeMetadata } from "@/types/canvas";
import { createCanvasNode } from "./canvas-project-domain";

export function createToolboxWorkflow(tool: ToolboxWorkflow, presetId: string, kind: WorkbenchKind) {
    const preset = tool.presets.find((item) => item.id === presetId && item.enabled !== false);
    if (tool.kind !== kind || !preset?.promptTemplate.trim() || !tool.inputContract) {
        throw new Error("所选工具或预设已不可用，请返回工具箱重新选择。");
    }
    const contract = tool.inputContract;
    const makeNode = (type: CanvasNodeType, title: string, x: number, y: number, width: number, height: number, metadata: CanvasNodeMetadata = {}) => ({
        ...createCanvasNode(type, { x, y }, metadata),
        title,
        position: { x, y },
        width,
        height,
    });
    const nodes: CanvasNodeData[] = [makeNode(CanvasNodeType.Text, preset.name, 0, 0, 360, 240, { content: preset.promptTemplate, status: "success" })];
    const requirements: NonNullable<CanvasNodeMetadata["generationInputRequirements"]> = { text: 1 + (contract.minTextReferences || 0) };
    for (let i = 0; i < (contract.minTextReferences || 0); i++) {
        nodes.push(makeNode(CanvasNodeType.Text, `参考文本 ${i + 1}`, 0, nodes.length * 280, 360, 240));
    }
    const nodeTypes = { image: CanvasNodeType.Image, video: CanvasNodeType.Video, audio: CanvasNodeType.Audio };
    for (const slot of contract.slots) {
        const media = slot.mediaTypes[0];
        if (!media || !nodeTypes[media]) throw new Error("所选工具缺少有效的参考素材类型");
        const min = Math.max(slot.minCount, slot.required ? 1 : 0);
        if (min > 0) requirements[media] = (requirements[media] || 0) + min;
        for (let index = 0; index < Math.max(1, min); index++) {
            nodes.push(makeNode(nodeTypes[media], min > 1 ? `${slot.name} ${index + 1}` : slot.name, 0, nodes.length * 280, 360, 240));
        }
    }
    const output = makeNode(nodeTypes[kind], tool.name, 470, Math.max(0, (nodes.length * 280 - 405) / 2), 720, 405, {
        generationMode: kind,
        includeConnectedText: true,
        generationInputRequirements: requirements,
    });
    const connections: CanvasConnection[] = nodes.map((source) => ({
        id: `${source.id}-${output.id}`,
        fromNodeId: source.id,
        toNodeId: output.id,
        fromAnchorRatio: 0.5,
        toAnchorRatio: 0.5,
    }));
    nodes.push(output);
    return { title: tool.name, nodes, connections };
}
