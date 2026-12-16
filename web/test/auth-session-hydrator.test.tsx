import { afterAll, afterEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AuthSessionPayload } from "../src/services/api/auth";
import { ApiError } from "../src/services/api/request";

const dom = new Window({ url: "https://canvas.example/admin/settings/appearance" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

let session = async (): Promise<AuthSessionPayload> => ({ user: null });
let apply = async (_payload: AuthSessionPayload): Promise<void> => {};
const applied: AuthSessionPayload[] = [];
const diagnostics: Array<{ code?: string }> = [];
const includes: (string | undefined)[] = [];
mock.module("@/services/api/auth", () => ({ getAuthSession: (include?: string) => { includes.push(include); return session(); }, invalidateAuthSessionCache: () => {} }));
mock.module("@/lib/user-session", () => ({ applyUserSession: (payload: AuthSessionPayload) => { applied.push(payload); return apply(payload); } }));
mock.module("@/lib/workspace-route-modules", () => ({ preloadWorkspaceRoute: () => {} }));
mock.module("@/services/diagnostics/client-diagnostics", () => ({ recordDiagnosticEvent: (event: { code?: string }) => diagnostics.push(event) }));
mock.module("@/stores/use-interface-locale-store", () => ({ useInterfaceTranslation: () => ({ t: (key: string) => key }) }));
const { AuthSessionHydrator } = await import("../src/components/auth/auth-session-hydrator");

let root: Root | undefined;
let container: HTMLDivElement;
function workspace(sessionOptional = false) {
    return <AuthSessionHydrator sessionOptional={sessionOptional}><main>workspace-shell</main></AuthSessionHydrator>;
}

async function render(sessionOptional = false) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => { root!.render(workspace(sessionOptional)); });
    return container;
}

afterEach(async () => {
    if (root) await act(async () => { root!.unmount(); });
    root = undefined;
    container?.remove();
    applied.length = 0;
    includes.length = 0;
    dom.history.replaceState(null, "", "/admin/settings/appearance");
    diagnostics.length = 0;
    session = async () => ({ user: null });
    apply = async () => {};
});
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

for (const [path, expected] of [
    ["/pricing?audience=team", "team-pricing"],
    ["/membership/?teamId=company", "team-pricing"],
    ["/pricing?teamId=company&audience=home", undefined],
    ["/membership?audience=team&purchase=credits", undefined],
    ["/pricing", undefined],
    ["/home?audience=team", undefined],
] as const) {
    test(`session pricing selection for ${path}`, async () => {
        dom.history.replaceState(null, "", path);
        await render();
        expect(includes).toEqual([expected]);
    });
}

test("a failed session read retains the recovery gate without inventing an anonymous session", async () => {
    session = async () => { throw new ApiError("unavailable", { status: 503 }); };
    const view = await render();
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    expect(applied).toHaveLength(0);
    expect(diagnostics.at(-1)?.code).toBe("startup.auth_session_failed");
});

test("a confirmed anonymous response restores the guest scope", async () => {
    const view = await render();
    expect(applied).toEqual([{ user: null }]);
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(view.textContent).toContain("workspace-shell");
});

test("a storage failure is reported separately and never retried as anonymous login", async () => {
    apply = async () => { throw new ApiError("storage rejected", { status: 401 }); };
    const view = await render();
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    expect(applied).toHaveLength(1);
    expect(diagnostics.at(-1)?.code).toBe("startup.workspace_init_failed");
});

test("an auth outage leaves public content visible and gates a later private navigation", async () => {
    let reads = 0;
    session = async () => {
        reads += 1;
        throw new ApiError("session timed out", { retryable: true });
    };
    const view = await render(true);
    expect(view.textContent).toContain("workspace-shell");
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(applied).toHaveLength(0);

    await act(async () => { root!.render(workspace()); });
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    expect(view.querySelector("main")).toBeNull();
    await act(async () => { root!.render(workspace(true)); });
    expect(view.textContent).toContain("workspace-shell");
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(reads).toBe(1);
});

test("manual reconnect reruns recovery and clears the failure only after success", async () => {
    session = async () => { throw new ApiError("unavailable", { status: 503 }); };
    const view = await render();
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    session = async () => ({ user: null });
    await act(async () => { view.querySelector("button")!.click(); });
    expect(applied).toEqual([{ user: null }]);
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(diagnostics.at(-1)?.code).toBe("startup.anonymous_ready");
});

test("the browser coming back online retries an interrupted session", async () => {
    session = async () => { throw new ApiError("offline", { retryable: true }); };
    const view = await render(true);
    expect(view.textContent).toContain("workspace-shell");
    session = async () => ({ user: null });
    await act(async () => { dom.dispatchEvent(new dom.Event("online")); });
    expect(applied).toEqual([{ user: null }]);
    expect(diagnostics.at(-1)?.code).toBe("startup.anonymous_ready");
});

test("returning to a public tab restores a failed session once without remounting its content", async () => {
    let reads = 0;
    session = async () => {
        if (++reads === 1) throw new ApiError("offline", { retryable: true });
        return { user: null };
    };
    const view = await render(true);
    const shell = view.querySelector("main");
    expect(shell).not.toBeNull();
    const visibility = async (state: "visible" | "hidden") => {
        Object.defineProperty(dom.document, "visibilityState", { configurable: true, value: state });
        await act(async () => { dom.document.dispatchEvent(new dom.Event("visibilitychange")); });
    };
    try {
        await visibility("hidden");
        expect(reads).toBe(1);
        await visibility("visible");
        await visibility("visible");
        expect(reads).toBe(2);
        expect(applied).toEqual([{ user: null }]);
        expect(view.querySelector("main")).toBe(shell);
    } finally {
        Reflect.deleteProperty(dom.document, "visibilityState");
    }
});
