import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { ComponentProps } from "react";
import type { CreationMessage } from "../../src/pages/create/creation-types";

const dom = new Window({ url: "http://localhost/create" });
Object.defineProperty(dom.document, "elementsFromPoint", { configurable: true, value: () => [] });
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    HTMLElement: dom.HTMLElement,
    HTMLAnchorElement: dom.HTMLAnchorElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    SVGElement: dom.SVGElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
}))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { CreationComposer } = await import("../../src/pages/create/creation-workspace");
const { CreationMessageView, CreationMessageReferences } = await import("../../src/pages/create/creation-workspace-messages");
const { defaultConfig } = await import("../../src/stores/use-config-store");
const { defaultModelCapabilityConfig } = await import("../../src/lib/model-capabilities");
const { CREATION_IMAGE_DRAG_TYPE, creationAttachmentFromResult } = await import("../../src/pages/create/creation-reference-drop");
const { buildCreationMentionReferences } = await import("../../src/pages/create/creation-references");
const { canvasResourceMentionToken } = await import("../../src/lib/canvas/canvas-resource-references");
afterAll(() => dom.happyDOM.abort());

test("用作参考图选择的是同一批结果中点击的图片", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const item: CreationMessage = { id: "done", role: "assistant", mode: "image", status: "done", content: "", createdAt: "2026-11-28T00:00:00Z", resultUrls: ["/first.png", "/second.png"] };
    const noop = () => {};
    const selectedImages: string[] = [];
    try {
        await act(async () =>
            root.render(
                <CreationMessageView
                    item={item}
                    shotNumber={0}
                    onRetryFailure={noop}
                    onRefreshResult={noop}
                    onRecoverMedia={noop}
                    onCreateVariant={noop}
                    onEditUserMessage={noop}
                    onContinueCanvas={noop}
                    openingCanvas={false}
                    onUseImageReference={async (image) => {
                        const attachment = await creationAttachmentFromResult(image, [item], []);
                        selectedImages.push(attachment.previewUrl);
                    }}
                />,
            ),
        );
        const actions = [...host.querySelectorAll("button")].filter((button) => button.textContent?.startsWith("用作参考图"));
        expect(actions.map((button) => button.textContent)).toEqual(["用作参考图 1", "用作参考图 2"]);
        await act(async () => actions[1].click());
        expect(selectedImages).toEqual(["/second.png"]);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

test("文件与生成图片拖到编辑区均追加；标签替换只消费一次；忙碌时不接收", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const drops: unknown[] = [],
        replacements: unknown[] = [];
    const noop = () => {};
    const capability = defaultModelCapabilityConfig();
    const props: ComponentProps<typeof CreationComposer> = {
        variant: "thread",
        mode: "image",
        prompt: "",
        setPrompt: noop,
        busy: false,
        generationActive: false,
        referenceReplacementBusy: false,
        referenceDropBusy: false,
        onReferenceDrop: (drop) => drops.push(drop),
        uploading: false,
        uploadFailures: [],
        inputIssues: [],
        submissionBlocked: false,
        onAddFiles: noop,
        onRetryUploads: noop,
        onDismissUploadFailure: noop,
        fileInputRef: { current: null },
        onFileChange: noop,
        attachments: [],
        maxReferences: 3,
        references: [],
        onRemoveAttachment: noop,
        onClearAttachments: noop,
        onClearComposer: noop,
        onReorderAttachments: noop,
        onReplaceAttachment: noop,
        onReplaceReferenceFiles: (...args) => replacements.push(args),
        onOpenLibrary: noop,
        onModeChange: noop,
        model: "",
        modelRequirements: {},
        videoProfile: capability.video!,
        imageProfile: capability.image!,
        config: defaultConfig,
        onModelChange: noop,
        ratio: "1:1",
        setRatio: noop,
        seconds: "5",
        setSeconds: noop,
        quality: "auto",
        setQuality: noop,
        imageResolution: "auto",
        setImageResolution: noop,
        setImageParameters: noop,
        setTransparentBackground: noop,
        videoQuality: "720",
        setVideoQuality: noop,
        count: "1",
        setCount: noop,
        textStreaming: true,
        setTextStreaming: noop,
        textThinkingLevels: [],
        textThinkingLevel: "",
        textThinkingRequest: "auto",
        setTextThinkingLevel: noop,
        promptOptimizerProvider: null,
        composerFocusRef: { current: null },
        onPromptFocus: noop,
        onSubmit: noop,
    };
    const fire = async (target: Element, type: string, transfer: unknown) => {
        const event = new dom.Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "dataTransfer", { value: transfer });
        await act(async () => target.dispatchEvent(event as unknown as Event));
        return event.defaultPrevented;
    };
    const file = new File(["png"], "reference.png", { type: "image/png" });
    const transfer = { types: ["Files"], files: [file], items: [{ kind: "file", type: "image/png", getAsFile: () => file }], getData: () => "", dropEffect: "none" };
    try {
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...props} />
                </QueryClientProvider>,
            ),
        );
        const editor = host.querySelector("textarea, [contenteditable]")!;
        expect(await fire(editor, "dragover", transfer)).toBe(true);
        expect(host.textContent).toContain("松开添加参考图");
        expect(await fire(editor, "drop", transfer)).toBe(true);
        expect(drops).toEqual([{ kind: "files", files: [file] }]);
        await fire(editor, "drop", { types: [CREATION_IMAGE_DRAG_TYPE], files: [], items: [], getData: () => JSON.stringify({ messageId: "done", resultKey: "resource:image" }) });
        expect(drops[1]).toEqual({ kind: "result", image: { messageId: "done", resultKey: "resource:image" } });
        const attachment = { id: "image", name: "old.png", type: "image/png", dataUrl: "/old.png", previewUrl: "/old.png" };
        const references = buildCreationMentionReferences([], [attachment]);
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...props} attachments={[attachment]} references={references} prompt={canvasResourceMentionToken(references[0])} />
                </QueryClientProvider>,
            ),
        );
        const chip = host.querySelector("[data-mention-reference-id]")!;
        expect(chip).not.toBeNull();
        expect(chip.querySelector(".canvas-resource-inline-label")?.textContent).toBe("old.png");
        expect(host.querySelector(".creation-reference-card-preview")?.getAttribute("title")).toBe("old.png");
        await fire(chip, "drop", transfer);
        expect(replacements).toHaveLength(1);
        expect(drops).toHaveLength(2);
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...props} referenceDropBusy />
                </QueryClientProvider>,
            ),
        );
        await fire(host.querySelector(".creation-chat-composer")!, "drop", transfer);
        expect(drops).toHaveLength(2);

        let opened = 0;
        const studio = { modePicker: <button>模式</button>, history: <button>历史</button>, canUseSkills: true };
        const home = { ...props, variant: "empty" as const, studio, onOpenLibrary: () => opened++ };
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...home} />
                </QueryClientProvider>,
            ),
        );
        const upload = host.querySelector<HTMLButtonElement>(".creation-chat-writing-surface .studio-reference")!;
        await act(async () => upload.click());
        expect(opened).toBe(1);
        expect(host.querySelector(".creation-chat-dock")?.textContent).toContain("模式");
        expect(host.querySelector(".creation-chat-dock")?.textContent).toContain("历史");
        expect(host.querySelector(".studio-skills")).not.toBeNull();
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...home} studio={{ ...studio, canUseSkills: false }} attachments={[attachment]} references={references} />
                </QueryClientProvider>,
            ),
        );
        expect(host.querySelector(".studio-skills")).toBeNull();
        expect(host.querySelector(".studio-reference")).toBeNull();
        expect(host.querySelector(".creation-reference-card-preview")).not.toBeNull();
        await act(async () =>
            root.render(
                <QueryClientProvider client={client}>
                    <CreationComposer {...home} studio={undefined} />
                </QueryClientProvider>,
            ),
        );
        expect(host.querySelector(".studio-reference")).toBeNull();
        expect(host.querySelector(".creation-chat-dock")?.textContent).toContain("参考内容");
    } finally {
        await act(async () => root.unmount());
        client.clear();
        host.remove();
    }
});

test("已发送消息的引用标签优先显示附件名，历史消息缺少展示名时回退编号", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const named = buildCreationMentionReferences([], [{ id: "liman", name: "李蔓.jpg", type: "image/png", dataUrl: "/liman.jpg", previewUrl: "/liman.jpg" }])[0];
    const legacy = {
        id: "upload:legacy",
        nodeId: "upload:legacy",
        kind: "image" as const,
        label: "图片2",
        title: "当前参考内容",
        active: true,
        attachmentId: "legacy",
        mentionToken: "@[attachment:legacy]",
    };
    try {
        await act(async () => root.render(<CreationMessageReferences references={[named, legacy]} />));
        const pills = Array.from(host.querySelectorAll<HTMLElement>(".creation-user-message-reference"));
        expect(pills).toHaveLength(2);
        expect(pills[0].textContent).toBe("李蔓.jpg");
        expect(pills[0].getAttribute("title")).toBe("李蔓.jpg");
        expect(pills[1].textContent).toBe("图片2");
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});
