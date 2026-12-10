import { loadInterfaceLocale as preloadInterfaceLocale } from "../src/lib/interface-locale";
await preloadInterfaceLocale("en-US");

import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { ComponentProps } from "react";
import { interfaceTranslator, type InterfaceLocale } from "../src/lib/interface-locale";
import { resolveToolbarEntries, type ToolContext } from "../src/lib/canvas/tool-registry";
import { CanvasNodeType, type CanvasNodeData } from "../src/types/canvas";

const dom = new Window({ url: "http://localhost/" });
// Use the same animation path as the canvas context menu interaction harness.
Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, value: undefined });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
let locale: InterfaceLocale = "en-US";
mock.module("../src/stores/use-interface-locale-store", () => ({ useInterfaceTranslation: () => ({ locale, t: interfaceTranslator(locale) }) }));
const { CanvasNodeContextMenu } = await import("../src/components/canvas/canvas-context-menu");
const noAction = () => { throw new Error("Rendering may not invoke a command"); };

test("main toolbar localizes command and mode labels without losing state or dispatch", () => {
    let deleted = 0;
    const ctx = { locale: "en-US", selectedCount: 2, selectedNodeTypes: new Set(), selectedVideoCount: 0,
        canvasTool: "move", workspaceMode: "professional", isProjectLinked: false, canUndo: false, canRedo: true,
        addPanelOpen: true, appearancePanelOpen: false, settingsPanelOpen: false,
        handlers: { onDeleteSelected: () => { deleted++; } } } as ToolContext;
    const entries = resolveToolbarEntries("main", ctx, null);
    const add = entries.find(e => e.id === "tool-add")!;
    expect(add.kind === "command" && add.label).toBe("Add nodes");
    expect(add.kind === "command" && add.active).toBe(true);
    const undo = entries.find(e => e.id === "tool-undo")!;
    expect(undo.kind === "command" && undo.disabled).toBe(true);
    const modes = entries.find(e => e.id === "tool-canvas-mode")!;
    expect(modes.kind === "switch" && modes.value).toBe("move");
    expect(modes.kind === "switch" && modes.options.map(o => o.label)).toEqual(["Box select", "Hand tool"]);
    const remove = entries.find(e => e.id === "tool-delete")!;
    expect(remove.kind === "command" && remove.label).toBe("Delete 2 nodes");
    expect(remove.kind === "command" && remove.danger).toBe(true);
    expect(deleted).toBe(0);
    if (remove.kind === "command") remove.onClick({} as never);
    expect(deleted).toBe(1);
});

async function renderMenu(type: "canvas" | "node", node?: CanvasNodeData, selectedCount = 0, downloadableSelectionCount = 0, onDownloadSelection?: () => void) {
    const props = { menu: { type, x: 20, y: 80, position: { x: 0, y: 0 } }, node, selectedCount,
        downloadableSelectionCount, onDownloadSelection, canUndo: false, canRedo: false, canPaste: false, onClose: noAction } as ComponentProps<typeof CanvasNodeContextMenu>;
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    try {
        await act(async () => root.render(<CanvasNodeContextMenu {...props} />));
        const menu = document.querySelector<HTMLElement>("[data-canvas-context-menu]");
        expect(menu?.parentElement).toBe(document.body);
        return menu!;
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
}

function menuButton(menu: HTMLElement, label: string) {
    return [...menu.querySelectorAll("button")].find(button => button.textContent?.startsWith(label));
}

test("root canvas menu translates disabled actions without changing clipboard or undo state", async () => {
    locale = "en-US";
    const menu = await renderMenu("canvas");
    for (const label of ["Canvas commands", "Add nodes", "Upload here", "Insert from asset library", "History and clipboard"]) expect(menu.textContent).toContain(label);
    for (const label of ["Undo", "Redo", "Paste"]) expect(menuButton(menu, label)?.disabled).toBe(true);
    locale = "zh-CN";
    expect((await renderMenu("canvas")).textContent).toContain("画布命令");
});

test("node menus retain author titles and interpolate selection counts", async () => {
    locale = "en-US";
    const node = { id: "test", type: CanvasNodeType.Text, title: "原始标题 {name}", metadata: { content: "原始正文" } } as CanvasNodeData;
    const menu = await renderMenu("node", node);
    expect(menu.textContent).toContain("原始标题 {name}");
    expect(menuButton(menu, "Open expanded editor")?.disabled).toBe(false);
    expect(menuButton(menu, "Copy text")?.disabled).toBe(false);
    const multi = await renderMenu("node", node, 3);
    expect(multi.textContent).toContain("3 nodes selected");
    expect(menuButton(multi, "Delete 3 nodes")).toBeDefined();
    expect(node.metadata?.content).toBe("原始正文");
});

test("multi-select context menu offers independent media downloads only when resources are eligible", async () => {
    locale = "zh-CN";
    const textNode = { id: "text", type: CanvasNodeType.Text, title: "备注", metadata: { content: "文本" } } as CanvasNodeData;
    const menu = await renderMenu("node", textNode, 3, 2, noAction);
    const download = menuButton(menu, "下载 2 个资源");
    expect(download?.disabled).toBe(false);
    expect(download?.textContent).toContain("逐个下载，跳过 1 个无有效媒体资源的节点");

    const emptySelection = await renderMenu("node", textNode, 2, 0);
    const emptyDownload = menuButton(emptySelection, "下载资源");
    expect(emptyDownload?.disabled).toBe(true);
    expect(emptyDownload?.textContent).toContain("选区内没有可下载的媒体资源");

    expect((await renderMenu("node", textNode, 1, 1, noAction)).textContent).not.toContain("下载资源");
});

test("media and empty-node commands retain disabled state and translated fallbacks", async () => {
    locale = "en-US";
    const media = await renderMenu("node", { id: "image", type: CanvasNodeType.Image, metadata: {} } as CanvasNodeData);
    for (const label of ["Image node", "Set asset category", "Upload to Ark asset library", "Delete node"]) expect(media.textContent).toContain(label);
    expect(menuButton(media, "Copy image URL")?.disabled).toBe(true);
    const text = await renderMenu("node", { id: "text", type: CanvasNodeType.Text, metadata: {} } as CanvasNodeData);
    expect(text.textContent).toContain("Text node");
    for (const label of ["Save to my assets", "Copy text", "Paste"]) expect(menuButton(text, label)?.disabled).toBe(true);
    locale = "zh-CN";
    expect((await renderMenu("node", { id: "text", type: CanvasNodeType.Text, metadata: {} } as CanvasNodeData)).textContent).toContain("文本节点");
});
