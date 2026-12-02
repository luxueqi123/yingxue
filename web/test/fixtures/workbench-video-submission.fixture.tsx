import assert from "node:assert/strict";
import { mock } from "bun:test";
import { Window } from "happy-dom";
import type { AiConfig } from "../../src/stores/use-config-store";
import type { ModelQuoteRequest } from "../../src/services/api/logical-models";
import type { CreateWorkbenchTaskInput, WorkbenchTemplateReference, WorkbenchTool } from "../../src/services/api/workbench";
const dom = new Window({ url: "http://localhost/" });
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
}))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
const storage = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
mock.module("@/lib/localforage-storage", () => ({ localForageStorage: storage, localForageStorageForScope: () => storage }));
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MemoryRouter, useLocation, useNavigate } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const antd = await import("antd");
const errors: string[] = [];
const app = { message: { error: (v: string) => errors.push(v), warning: (v: string) => errors.push(v), success() {} }, modal: {} };
mock.module("antd", () => ({ ...antd, App: { useApp: () => app } }));
const stores = await import("../../src/stores/use-config-store");
let config: AiConfig;
mock.module("@/stores/use-config-store", () => ({ ...stores, useEffectiveConfig: () => config }));
const api = await import("../../src/services/api/workbench");
const requests: Parameters<typeof api.createWorkbenchTask>[0][] = [];
const paidQuotes: CreateWorkbenchTaskInput[] = [];
const orders: { template: CreateWorkbenchTaskInput; expectedAmountFen: number }[] = [];
const imports = new Map<string, (value: WorkbenchTemplateReference) => void>();
const tool: WorkbenchTool = {
    id: "test-template",
    name: "测试模板",
    kind: "video",
    categoryId: "video",
    subtitle: "",
    description: "",
    enabled: true,
    sortOrder: 0,
    presets: [{ id: "test-preset", name: "制作同款", promptTemplate: "测试同款任务" }],
    inputContract: { promptRequired: true, minTextReferences: 0, slots: [{ key: "template-reference-video", name: "参考片段", required: true, minCount: 1, maxCount: 1, mediaTypes: ["video"] }] },
    resultExample: { videoUrl: "https://example.test/preview" },
};
mock.module("@/services/api/workbench", () => ({
    ...api,
    listWorkbenchTools: async (_kind: string, _signal: AbortSignal, _admin: boolean, selected: string) => ({ tools: selected === tool.id ? [tool] : [] }),
    listWorkbenchTasks: async () => [],
    importTemplateReference: (_toolId: string, clip: string) => new Promise<WorkbenchTemplateReference>((resolve) => imports.set(clip, resolve)),
    resolveWorkbenchResourceURL: async (id: string) => "https://example.test/" + id,
    quoteTemplateVideo: async (input: CreateWorkbenchTaskInput) => {
        paidQuotes.push(input);
        return { amountFen: 42, microcredits: 41600000 };
    },
    createWorkbenchTask: async (input: Parameters<typeof api.createWorkbenchTask>[0]) => {
        requests.push(input);
        throw new Error("transport boundary reached");
    },
}));
mock.module("@/components/payment/purchase-method-picker", () => ({ usePurchaseMethod: () => ({ picker: null, method: { providerId: 1, method: "alipay" }, quote: () => true, quoteHint: () => null }) }));
mock.module("@/components/payment/use-payment-order-flow", () => ({
    usePaymentOrderFlow: () => ({
        start: async (_tool: string, _provider: number, _method: string, order: (typeof orders)[number]) => {
            orders.push(order);
            return true;
        },
        creating: false,
        showOrder: async () => {},
        dialog: null,
    }),
}));
mock.module("@/components/ui/product/app-modal/app-modal", () => ({ AppModal: ({ open, children }: { open: boolean; children?: React.ReactNode }) => (open ? children : null) }));
const quoteApi = await import("../../src/services/api/logical-models");
const quotes: ModelQuoteRequest[] = [];
mock.module("@/services/api/logical-models", () => ({
    ...quoteApi,
    quoteModel: async (input: ModelQuoteRequest) => {
        quotes.push(input);
        return { quote: { amountMicrocredits: 0 } };
    },
}));
const composer = await import("../../src/pages/workbench/workbench-composer");
let submit: undefined | (() => void);
let setPrompt: undefined | ((value: string) => void);
mock.module("../../src/pages/workbench/workbench-composer", () => ({
    ...composer,
    ComposerFooter: (props: { onSubmit(): void }) => {
        submit = props.onSubmit;
        return null;
    },
}));
mock.module("@/components/canvas/canvas-resource-mention-textarea", () => ({
    CanvasResourceMentionTextarea: (props: { onChange(value: string): void }) => {
        setPrompt = props.onChange;
        return null;
    },
}));
const { useCreationPreferencesStore } = await import("../../src/stores/use-creation-preferences-store");
const { useUserStore } = await import("../../src/stores/use-user-store");
const { defaultModelCapabilityConfig } = await import("../../src/lib/model-capabilities");
const { WorkbenchPage } = await import("../../src/pages/workbench/image-workbench-page");
const { translate } = await import("../../src/i18n");
useUserStore.setState({ features: { ...useUserStore.getState().features, creditsEnabled: true } });
try {
    for (const supportedAudio of [false, true]) {
        const protocol = "newapi-channel-2";
        const capability = defaultModelCapabilityConfig(protocol);
        capability.video!.duration = { selection: "enum", values: [5, 10], default: 5 };
        capability.video!.ratios = ["16:9"];
        capability.video!.defaultRatio = "16:9";
        capability.video!.resolutions = ["720p"];
        capability.video!.defaultResolution = "720p";
        capability.video!.generateAudio = { supported: supportedAudio, default: false };
        capability.video!.watermark = { supported: false, default: false };
        config = {
            ...stores.defaultConfig,
            videoGenerateAudio: "true",
            videoWatermark: "true",
            model: "test::model",
            videoModel: "test::model",
            channels: [
                stores.createModelChannel({
                    id: "test",
                    scope: "system",
                    baseUrl: "/api",
                    apiKey: "fixture-only",
                    models: ["model"],
                    modelCosts: [{ model: "model", capability: "video", protocol, capabilityConfig: capability, billingMode: "fixed_request", unitPriceMicrocredits: 0 }],
                }),
            ],
        };
        useCreationPreferencesStore.setState({ hydrated: true, preferences: { video: { seconds: "30", ratio: "21:9", videoQuality: "2K" } } });
        const host = document.createElement("div");
        document.body.append(host);
        const root = createRoot(host);
        const queryClient = new QueryClient();
        try {
            await act(async () =>
                root.render(
                    <MemoryRouter>
                        <QueryClientProvider client={queryClient}>
                            <WorkbenchPage kind="video" />
                        </QueryClientProvider>
                    </MemoryRouter>,
                ),
            );
            assert.ok(setPrompt);
            assert.ok(submit);
            assert.equal(host.querySelector(".wb-composer-head a"), null);
            await act(async () => setPrompt!("测试提示词"));
            await act(async () => submit!());
            const request = requests.pop();
            assert.ok(request, errors.join(";"));
            const expected = { seconds: 5, ratio: "16:9", resolution: "720p" };
            assert.equal(request.parameters.seconds, expected.seconds);
            assert.equal(request.parameters.ratio, expected.ratio);
            assert.equal(request.parameters.resolution, expected.resolution);
            assert.equal(request.parameters.generateAudio, supportedAudio ? true : undefined);
            assert.equal(request.parameters.watermark, undefined);
            const quote = quotes.at(-1)!;
            assert.ok(quote);
            assert.equal(quote.intent.options.videoSeconds, expected.seconds);
            assert.equal(quote.intent.options.size, expected.ratio);
            assert.equal(quote.intent.options.vquality, expected.resolution);
            assert.equal(quote.intent.options.videoGenerateAudio, supportedAudio ? true : undefined);
        } finally {
            await act(async () => root.unmount());
            queryClient.clear();
            host.remove();
        }
    }
    const protocol = "newapi-channel-2";
    const capability = defaultModelCapabilityConfig(protocol);
    const video = capability.video!;
    video.references.maxVideos = 1;
    video.ratios = ["16:9", "9:16", "1:1"];
    video.defaultRatio = "16:9";
    video.duration = { selection: "enum", values: [5, 10, 15], default: 5 };
    const secondModel = structuredClone(capability);
    secondModel.video!.duration = { selection: "enum", values: [4, 8], default: 4 };
    secondModel.video!.ratios = ["4:3", "3:4"];
    secondModel.video!.defaultRatio = "4:3";
    config = {
        ...config!,
        channels: [
            stores.createModelChannel({
                ...config!.channels[0],
                models: ["model", "second"],
                modelCosts: [capability, secondModel].map((capabilityConfig, index) => ({ model: index ? "second" : "model", capability: "video", protocol, capabilityConfig, billingMode: "fixed_request", unitPriceMicrocredits: 0 })),
            }),
        ],
    };
    useCreationPreferencesStore.setState({ hydrated: true, preferences: { video: { seconds: "5", ratio: "16:9" } } });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const queryClient = new QueryClient();
    let navigate: ReturnType<typeof useNavigate>;
    let currentLocation: ReturnType<typeof useLocation>;
    function Scene() {
        navigate = useNavigate();
        currentLocation = useLocation();
        return <WorkbenchPage kind="video" />;
    }
    const route = "/toolbox/video?remix=1&tool=" + tool.id;
    const render = () =>
        root.render(
            <MemoryRouter initialEntries={[route]}>
                <QueryClientProvider client={queryClient}>
                    <Scene />
                </QueryClientProvider>
            </MemoryRouter>,
        );
    const click = async (label: string) => {
        const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
        assert.ok(button, "missing button: " + label + " / " + [...host.querySelectorAll("button")].map((item) => item.textContent).join(", "));
        await act(async () => button.click());
    };
    const deliverClip = async (id: string, data: WorkbenchTemplateReference) => {
        const resolve = imports.get(id);
        assert.ok(resolve, "clip import did not start: " + id);
        await act(async () => resolve(data));
    };
    const checkPurchaseAndTask = async (resourceId: string, seconds: number, ratio: string, durationMs: number) => {
        await click(translate("creator.single"));
        const quote = paidQuotes.at(-1)!;
        assert.equal(quote?.parameters.seconds, seconds, errors.join(";"));
        assert.equal(quote.parameters.ratio, ratio);
        assert.ok(quote.references?.some((item) => item.resourceId === resourceId));
        const estimate = quotes.at(-1)!.intent;
        assert.equal(estimate.options.videoSeconds, seconds);
        assert.equal(estimate.options.size, ratio);
        assert.deepEqual(estimate.referenceVideoDurationsMs, [durationMs]);
        await click(translate("creator.pay"));
        assert.deepEqual(orders.at(-1), { template: quote, expectedAmountFen: 42 });
        await act(async () => submit!());
        const request = requests.pop()!;
        assert.deepEqual(request.parameters, quote.parameters);
        assert.deepEqual(request.references, quote.references);
    };
    try {
        await act(async () => render());
        assert.equal(host.querySelector(".wb-composer-head a")?.getAttribute("href"), "/video-templates");
        await deliverClip("", { resourceId: "default-clip", durationMs: 13399, width: 1080, height: 1920 });
        await checkPurchaseAndTask("default-clip", 15, "9:16", 13399);
        await act(async () => navigate(route + "&clip=older"));
        const detailPath = "/video-templates/" + tool.id + "?clip=next&preset=test-preset";
        const returnState = { listSearch: "q=example&category=sport" };
        await act(async () => navigate(route + "&clip=next&paymentOrder=test-return", { state: { returnTo: detailPath, returnState } }));
        await deliverClip("older", { resourceId: "obsolete", durationMs: 5100, width: 640, height: 480 });
        const previousQuoteCount = paidQuotes.length;
        await click(translate("creator.single"));
        assert.equal(paidQuotes.length, previousQuoteCount);
        assert.equal(
            [...host.querySelectorAll("button")].some((item) => item.textContent?.includes("上传参考片段")),
            false,
        );
        await click("5 秒");
        await deliverClip("next", { resourceId: "next", durationMs: 11900, width: 1000, height: 1000 });
        await checkPurchaseAndTask("next", 5, "1:1", 11900);
        config = { ...config, model: "test::second", videoModel: "test::second" };
        await act(async () => render());
        await checkPurchaseAndTask("next", 8, "4:3", 11900);
        const back = host.querySelector<HTMLAnchorElement>(".wb-composer-head a");
        assert.equal(back?.getAttribute("href"), detailPath);
        await act(async () => back!.click());
        assert.equal(currentLocation!.pathname + currentLocation!.search, detailPath);
        assert.deepEqual(currentLocation!.state, returnState);
    } finally {
        await act(async () => root.unmount());
        queryClient.clear();
        host.remove();
    }
    console.log("workbench video submission: passed");
} finally {
    dom.happyDOM.abort();
}
