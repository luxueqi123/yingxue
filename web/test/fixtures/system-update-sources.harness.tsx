import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { Window } from "happy-dom";
import type { SystemUpdateStatus } from "../../src/services/api/system-update";

const dom = new Window({ url: "http://localhost:3000/admin/settings/system-update" });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    HTMLButtonElement: dom.HTMLButtonElement,
    HTMLAnchorElement: dom.HTMLAnchorElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    MouseEvent: dom.MouseEvent,
    KeyboardEvent: dom.KeyboardEvent,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { App, ConfigProvider } = await import("antd");
// 只隔离无关导航外壳；更新页面、来源组件、共享设置卡、按钮和 Select 均使用真实实现。
mock.module("../../src/pages/admin/components/admin-shell", () => ({
    AdminPageFrame: ({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) => (
        <main data-admin-root>
            <h1>{title}</h1>
            {actions}
            {children}
        </main>
    ),
}));
const { default: SystemUpdatePage } = await import("../../src/pages/admin/settings/system-update-page");
const { apiClient } = await import("../../src/services/api/request");
const originalAdapter = apiClient.defaults.adapter;
const endpoint = "/admin/system-update";
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let server: SystemUpdateStatus;
let calls: InternalAxiosRequestConfig[];
let failSave: boolean;

function availableRelease() {
    return { version: "v2.0.0", name: "v2.0.0", body: "release", url: "https://github.com/ddcat-ai/open-ai-canvas/releases/tag/v2.0.0", publishedAt: "2026-11-11T00:00:00Z", prerelease: false };
}

async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

function button(label: string) {
    const node = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent?.trim() === label);
    expect(node, label).toBeDefined();
    return node!;
}

async function click(label: string) {
    expect(button(label).disabled).toBe(false);
    await act(async () => {
        button(label).click();
    });
    await settle();
}

async function mount() {
    await act(async () => {
        root.render(
            <ConfigProvider>
                <App>
                    <SystemUpdatePage />
                </App>
            </ConfigProvider>,
        );
    });
    await settle();
}

beforeEach(() => {
    calls = [];
    failSave = false;
    server = {
        supported: true,
        connected: true,
        repository: "ddcat-ai/open-ai-canvas",
        deployment: "docker-compose-host-updater",
        currentVersion: "v1.0.0",
        latestRelease: availableRelease(),
        updateAvailable: true,
        sources: { githubSource: "direct", imageSource: "ghcr" },
        checks: [],
        operation: { phase: "ready", automaticRollback: false, logs: [] },
    };
    apiClient.defaults.adapter = async (config): Promise<AxiosResponse> => {
        calls.push(config);
        let code = 0;
        if (config.url === `${endpoint}/sources`) {
            if (failSave) code = 500;
            else server = { ...server, sources: JSON.parse(config.data as string), latestRelease: undefined, updateAvailable: false, sourceProbe: undefined };
        } else if (config.url === `${endpoint}/sources/test`) {
            server = { ...server, sourceProbe: { id: "probe-1", status: "running", sources: server.sources!, startedAt: "2026-11-12T00:00:00Z", checks: [{ key: "backend", label: "Backend 镜像清单", status: "pending", blocking: false }] } };
        } else if (config.url === `${endpoint}/check`) {
            if (server.operation.phase !== "waiting_release") {
                server = { ...server, latestRelease: availableRelease(), updateAvailable: true };
            }
        } else if (config.url === `${endpoint}/start`) {
            server = { ...server, operation: { ...server.operation, phase: "preflight" } };
        }
        return { config, status: 200, statusText: "OK", headers: {}, data: { code, msg: code ? "保存失败" : "ok", data: structuredClone(server) } };
    };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    host.remove();
});

afterAll(async () => {
    apiClient.defaults.adapter = originalAdapter;
    await dom.happyDOM.close();
    for (const [key, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

test("未保存来源阻止检测和更新，持久化后必须重新检查版本", async () => {
    await mount();
    expect(button("一键更新").disabled).toBe(false);
    await click("镜像加速GH-Proxy + 南京大学镜像源");
    expect(host.textContent).toContain("gh-proxy.com → GitHub");
    expect(button("检查更新").disabled).toBe(true);
    expect(button("一键更新").disabled).toBe(true);
    expect(button("测试连通性").disabled).toBe(true);
    await click("保存来源");
    const write = calls.find((call) => call.url === `${endpoint}/sources`)!;
    expect(write.method).toBe("put");
    expect(JSON.parse(write.data)).toEqual({ githubSource: "gh_proxy", imageSource: "nju" });
    expect(button("一键更新").disabled).toBe(true);
    expect(button("检查更新").disabled).toBe(false);
    await click("检查更新");
    expect(button("一键更新").disabled).toBe(false);
});

test("打开页面自动检查，点一次更新直接提交目标版本", async () => {
    server = { ...server, latestRelease: undefined, updateAvailable: false, operation: { ...server.operation, phase: "idle" } };
    await mount();
    expect(calls.filter((call) => call.url === `${endpoint}/check`)).toHaveLength(1);
    await click("一键更新");
    const starts = calls.filter((call) => call.url === `${endpoint}/start`);
    expect(starts).toHaveLength(1);
    expect(JSON.parse(starts[0].data)).toEqual({ targetVersion: "v2.0.0" });
    expect(button("一键更新").disabled).toBe(true);
});

test("更新中回到前台立即读进度，旧请求不能覆盖成功状态，也不重复提交", async () => {
    await mount();
    await click("一键更新");
    const hidden = Object.getOwnPropertyDescriptor(document, "hidden");
    const visibility = async (value: boolean) => {
        Object.defineProperty(document, "hidden", { configurable: true, value });
        await act(async () => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await settle();
    };
    const adapter = apiClient.defaults.adapter;
    if (typeof adapter !== "function") throw new Error("missing test adapter");
    const reads = () => calls.filter((call) => call.url === endpoint);
    const paused = Promise.withResolvers<void>();
    let hold = true;
    apiClient.defaults.adapter = async (config) => {
        const response = await adapter(config);
        if (hold && config.url === endpoint) {
            hold = false;
            await paused.promise;
        }
        return response;
    };
    try {
        await visibility(true);
        expect(reads()).toHaveLength(1);
        await visibility(false);
        await visibility(false);
        expect(reads()).toHaveLength(2);
        await visibility(true);
        expect(reads()[1].signal?.aborted).toBe(true);
        server = { ...server, currentVersion: "v2.0.0", updateAvailable: false, operation: { ...server.operation, phase: "succeeded" } };
        await visibility(false);
        expect(reads()).toHaveLength(3);
        expect(host.textContent).toContain("更新成功");
        paused.resolve();
        await settle();
        await visibility(true);
        await visibility(false);
        expect(host.textContent).toContain("更新成功");
        expect(host.textContent).not.toContain("前置检查");
        expect(button("一键更新").disabled).toBe(true);
        expect(reads()).toHaveLength(3);
        expect(calls.filter((call) => call.url === `${endpoint}/start`)).toHaveLength(1);
        expect(calls.filter((call) => call.url === `${endpoint}/check`)).toHaveLength(1);
    } finally {
        paused.resolve();
        apiClient.defaults.adapter = adapter;
        if (hidden) Object.defineProperty(document, "hidden", hidden);
        else Reflect.deleteProperty(document, "hidden");
    }
});

test("等待安装包时显示同步记录，通过检查后允许一键更新", async () => {
    server = {
        ...server,
        repository: "luxueqi123/yingxue",
        upstreamVersion: "v1.9.2",
        latestRelease: undefined,
        updateAvailable: false,
        operation: { ...server.operation, phase: "waiting_release" },
    };
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let visibility = "hidden";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    const timers = spyOn(window, "setTimeout");
    try {
        await mount();
        expect(timers.mock.calls.some(([, delay]) => delay === 60_000 || delay === 600_000)).toBe(false);
        visibility = "visible";
        await act(async () => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(timers.mock.calls.some(([, delay]) => delay === 600_000)).toBe(true);
    } finally {
        timers.mockRestore();
        if (visibilityDescriptor) Object.defineProperty(document, "visibilityState", visibilityDescriptor);
        else Reflect.deleteProperty(document, "visibilityState");
    }
    expect(host.textContent).toContain("暂无对应上游 v1.9.2 的可安装版本");
    expect(host.querySelector('a[href="https://github.com/luxueqi123/yingxue/actions/workflows/sync-upstream-release.yml"]')).not.toBeNull();
    expect(button("一键更新").disabled).toBe(true);
    expect(calls.some((call) => call.url === `${endpoint}/start`)).toBe(false);

    server = { ...server, operation: { ...server.operation, phase: "ready" } };
    await click("检查更新");
    await click("一键更新");
    expect(calls.filter((call) => call.url === `${endpoint}/start`)).toHaveLength(1);
    expect(host.textContent).toContain("前置检查");
});

test("来源检测异步轮询，运行中锁定控件，失败详情可见", async () => {
    await mount();
    await click("测试连通性");
    expect(button("官方直连GitHub + GHCR").disabled).toBe(true);
    expect(button("检查更新").disabled).toBe(true);
    server = { ...server, sourceProbe: { ...server.sourceProbe!, status: "failed", checks: [{ key: "backend", label: "Backend 镜像清单", status: "failed", detail: "registry unavailable", blocking: false }] } };
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2700));
    });
    await settle();
    expect(host.textContent).toContain("registry unavailable");
    expect(host.textContent).toContain("检测未通过");
    expect(button("官方直连GitHub + GHCR").disabled).toBe(false);
});

test("来源检测挂在后台时，切回页面只读检测结果", async () => {
    await mount();
    await click("测试连通性");
    const hidden = Object.getOwnPropertyDescriptor(document, "hidden");
    try {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
        server = { ...server, sourceProbe: { ...server.sourceProbe!, status: "succeeded", checks: [] } };
        Object.defineProperty(document, "hidden", { configurable: true, value: false });
        await act(async () => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await settle();
        expect(button("检查更新").disabled).toBe(false);
        expect(calls.filter((call) => call.url === `${endpoint}/sources/test`)).toHaveLength(1);
        expect(calls.filter((call) => call.url === `${endpoint}/check`)).toHaveLength(1);
        expect(calls.at(-1)?.method).toBe("get");
        expect(calls.at(-1)?.url).toBe(endpoint);
    } finally {
        if (hidden) Object.defineProperty(document, "hidden", hidden);
        else Reflect.deleteProperty(document, "hidden");
    }
});

test("保存失败保留草稿，不假装配置已持久化", async () => {
    await mount();
    await click("镜像加速GH-Proxy + 南京大学镜像源");
    failSave = true;
    await click("保存来源");
    expect(server.sources).toEqual({ githubSource: "direct", imageSource: "ghcr" });
    expect(host.textContent).toContain("尚未保存");
    expect(button("保存来源").disabled).toBe(false);
    expect(button("检查更新").disabled).toBe(true);
});

test("两类来源可以独立混合选择", async () => {
    await mount();
    await click("镜像加速GH-Proxy + 南京大学镜像源");
    const details = host.querySelector("details")!;
    await act(async () => {
        details.open = true;
    });
    const input = host.querySelector<HTMLInputElement>('[role="combobox"][aria-label="容器镜像来源"]')!;
    await act(async () => {
        input.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true }));
    });
    await settle();
    const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((node) => node.textContent?.trim() === "GHCR · ghcr.io");
    expect(option).toBeDefined();
    await act(async () => {
        option!.click();
    });
    await settle();
    expect(host.textContent).toContain("当前为混合配置");
    await click("保存来源");
    expect(server.sources).toEqual({ githubSource: "gh_proxy", imageSource: "ghcr" });
});

test("更新器不提供配置时来源控件不可用", async () => {
    server.sources = undefined;
    await mount();
    expect(host.textContent).toContain("当前更新器未提供来源配置");
    expect(button("官方直连GitHub + GHCR").disabled).toBe(true);
    expect(button("保存来源").disabled).toBe(true);
    expect(button("测试连通性").disabled).toBe(true);
});
