import { beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { type HTMLButtonElement, Window } from "happy-dom";
import { createBrowserRouter } from "react-router";
import { buildPricingBootstrap } from "../build/pricing-bootstrap";
import { INTERFACE_LOCALE_KEY } from "../src/lib/interface-locale-ids";

const web = resolve(import.meta.dir, "..");
const html = readFileSync(resolve(web, "index.html"), "utf8");
const boot = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("bootTimer"))!;
const plan = {
    id: "standard",
    name: "<img src=x>标准版",
    family: "creator",
    currency: "CNY",
    enabled: true,
    description: "",
    creditsAtPurchase: true,
    monthlyAmountFen: 20221,
    quarterlyAmountFen: 60662,
    annualAmountFen: 202208,
    monthlyProductId: "m",
    quarterlyProductId: "q",
    annualProductId: "y",
    monthlyCreditsMicrocredits: 0,
    storageBytes: 0,
    concurrentTasks: 1,
};
const catalog = JSON.stringify({ plans: [plan, { ...plan, id: "personal", creditsAtPurchase: false }], usdCnyRate: "7" });
let initial: string;
let hints: string;

beforeAll(async () => {
    const inline = await buildPricingBootstrap(web, [
        "assets/pricing-screen-1Abcde_f.js",
        "assets/pricing-screen-2Abcde-f.css",
        "assets/pricing-shared-12345678.js",
        "assets/pricing-shared-controls-12345678.js",
        "assets/workspace-session-12345678.js",
        "assets/session-controls-12345678.js",
        "assets/pricing-reference-12345678.js",
        "assets/pricing-studio-calculator-12345678.js",
        "assets/canvas-editor-12345678.js",
        "assets/workspace-startup-12345678.js",
    ]);
    hints = inline.split("<script>")[0];
    expect(hints).toStartWith('<!--pricing-bootstrap:start--><template id="pricing-preloads">');
    expect(hints).toEndWith("</template>");
    expect(hints.match(/rel="modulepreload" crossorigin/g)).toHaveLength(5);
    expect(hints).toContain('rel="preload" as="style" crossorigin href="/assets/pricing-screen-2Abcde-f.css"');
    expect(hints).not.toMatch(/pricing-reference|pricing-studio-calculator|canvas-editor|workspace-startup/);
    expect(inline).toEndWith("</script><!--pricing-bootstrap:end-->");
    initial = inline.match(/<script>([\s\S]+)<\/script>/)![1];
    expect(initial).not.toContain("import(");
    expect(initial).not.toContain("fetch(");
    expect(initial).not.toContain("/api/");
}, 30000);

function openPage(path: string, data = catalog, locale = "zh-CN") {
    const dom = new Window({ url: "https://canvas.example" + path, settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
    const { document, location, localStorage } = dom;
    localStorage.setItem(INTERFACE_LOCALE_KEY, JSON.stringify({ state: { locale } }));
    const node = document.createElement("script");
    node.type = "application/json";
    node.id = "public-membership-plans";
    node.textContent = data;
    document.head.append(node);
    const start = html.indexOf('<div id="root">');
    document.body.innerHTML = html.slice(start, html.indexOf("<script>", start)) + hints;
    expect(document.querySelector('link[rel="modulepreload"],link[rel="preload"]')).toBeNull();
    let timer: () => void;
    const listeners = new Map<string, (event: { detail: { status: number } }) => void>();
    const scope = {
        document,
        location,
        history: dom.history,
        PopStateEvent: dom.PopStateEvent,
        dispatchEvent: dom.dispatchEvent.bind(dom),
        localStorage,
        URL,
        URLSearchParams,
        performance,
        navigator: dom.navigator,
        MutationObserver: dom.MutationObserver,
        addEventListener: (name: string, fn: (event: { detail: { status: number } }) => void) => listeners.set(name, fn),
        removeEventListener: (name: string) => listeners.delete(name),
        clearTimeout() {},
        setTimeout(fn: () => void) {
            timer = fn;
        },
    };
    runInNewContext(boot, scope);
    runInNewContext(initial, scope);
    return { dom, document, node, listeners, slow: () => timer() };
}

test("the raw static index activates pricing hints only on the pricing route", async () => {
    for (const path of ["/welcome", "/assets/", "/canvas", "/inspirations/", "/", "/pricing/detail", "/pricing/", "/pricing?audience=team&months=3"]) {
        const { dom, document } = openPage(path);
        try {
            const pricing = path === "/pricing/" || path.startsWith("/pricing?");
            expect(document.head.querySelectorAll('link[rel="modulepreload"]')).toHaveLength(pricing ? 5 : 0);
            expect(document.head.querySelectorAll('link[rel="preload"][as="style"]')).toHaveLength(pricing ? 1 : 0);
        } finally {
            await dom.happyDOM.abort();
        }
    }
});

test("the actual bundled script shows the quarterly price while all external modules are unavailable", async () => {
    const { dom, document, node, slow } = openPage("/pricing?audience=team&months=3");
    try {
        const notice = document.getElementById("boot-recovery")!;
        expect(notice.querySelectorAll("article")).toHaveLength(1);
        expect(notice.querySelector("h2")?.textContent).toBe(plan.name);
        expect(notice.querySelector("img")).toBeNull();
        expect(notice.querySelector(".pricing-amount")?.textContent).toBe("¥606.62");
        expect(notice.querySelector(".pricing-price-row span")?.textContent).toBe("/ 季 / 席");
        expect(notice.querySelector(".pricing-period-credits strong")?.textContent).toBe("60,662");
        expect(notice.querySelectorAll(".pricing-periods button")).toHaveLength(3);
        expect(notice.querySelector(":scope > button")?.hasAttribute("hidden")).toBe(true);
        expect(node.isConnected).toBe(true);
        expect(document.getElementById("root")?.childNodes).toHaveLength(0);
        slow();
        expect(notice.querySelector(":scope > button")?.hasAttribute("hidden")).toBe(false);
        expect(notice.querySelector(".pricing-amount")?.textContent).toBe("¥606.62");
        document.getElementById("root")!.innerHTML = "<main data-pricing-page></main>";
        await dom.happyDOM.whenAsyncComplete();
        expect(notice.isConnected).toBe(false);
        expect(node.textContent).toBe(catalog);
    } finally {
        await dom.happyDOM.abort();
    }
});

test("each period updates all five per-seat quotes without checkout or team discounts", async () => {
    const plans = Array.from({ length: 5 }, (_, i) => ({
        ...plan,
        id: String(i),
        monthlyAmountFen: 100 + i,
        quarterlyAmountFen: 300 + i,
        annualAmountFen: 900 + i,
    }));
    const { dom, document } = openPage("/pricing?audience=team&months=3", JSON.stringify({ plans, usdCnyRate: "7" }));
    try {
        const buttons = document.querySelectorAll<HTMLButtonElement>(".pricing-periods button");
        for (const [button, base] of [
            [0, 9],
            [2, 1],
            [1, 3],
        ]) {
            buttons[button].click();
            expect(Array.from(document.querySelectorAll(".pricing-amount"), (el) => el.textContent)).toEqual(plans.map((_, i) => "¥" + (base + i / 100).toFixed(2)));
            expect(document.querySelectorAll("article button, .pricing-saving, .pricing-periods small")).toHaveLength(0);
        }
    } finally {
        await dom.happyDOM.abort();
    }
});

test("a cold selection survives router creation and changes again while the route is pending", async () => {
    const { dom, document } = openPage("/pricing?teamId=org&months=3&currency=CNY#plans");
    const buttons = document.querySelectorAll<HTMLButtonElement>(".pricing-periods button");
    const root = document.getElementById("root")!;
    const ready = Promise.withResolvers<void>();
    buttons[0].click();
    const router = createBrowserRouter(
        [
            {
                path: "/pricing",
                lazy: async () => {
                    await ready.promise;
                    return { Component: () => null };
                },
            },
        ],
        { window: dom as unknown as globalThis.Window, hydrationData: {} },
    );
    try {
        expect(router.state.location.search).toBe("?teamId=org&months=12&currency=CNY");
        expect(document.querySelector(".pricing-amount")?.textContent).toBe("¥2,022.08");
        root.innerHTML = "<div data-pricing-loading></div>";
        await dom.happyDOM.whenAsyncComplete();
        expect(router.state.initialized).toBe(false);
        buttons[1].click();
        buttons[2].click();
        expect(document.querySelector(".pricing-amount")?.textContent).toBe("¥202.21");
        expect(document.querySelector(".pricing-periods [aria-pressed=true]")?.textContent).toBe("月付");
        expect(document.querySelector(".pricing-month-equivalent")).toBeNull();
        expect(document.querySelector(".pricing-price-row span")?.textContent).toBe("/ 月 / 席");
        expect(dom.history.state.idx).toBe(0);
        ready.resolve();
        await dom.happyDOM.whenAsyncComplete();
        expect(router.state.initialized).toBe(true);
        expect(router.state.location.search).toBe("?teamId=org&months=1&currency=CNY");
        expect(router.state.location.hash).toBe("#plans");
        expect(root.querySelectorAll("#boot-recovery")).toHaveLength(1);
        document.querySelectorAll<HTMLButtonElement>(".pricing-audiences button")[0].click();
        expect(document.querySelectorAll("article")).toHaveLength(2);
        expect(dom.location.search).toBe("?months=1&currency=CNY&audience=personal");
        root.innerHTML = "<main data-pricing-page></main>";
        await dom.happyDOM.whenAsyncComplete();
        expect(document.getElementById("boot-recovery")).toBeNull();
    } finally {
        ready.resolve();
        router.dispose();
        await dom.happyDOM.abort();
    }
});

test("keep prices and recovery in the route while the shell is ready, then hand off to the loaded cards", async () => {
    const { dom, document, slow, listeners } = openPage("/pricing?audience=team&months=3");
    try {
        const notice = document.getElementById("boot-recovery")!;
        const root = document.getElementById("root")!;
        root.innerHTML = '<div class="ant-app"></div>';
        await dom.happyDOM.whenAsyncComplete();
        expect(notice.isConnected).toBe(true);
        expect(listeners.size).toBeGreaterThan(0);
        root.innerHTML = "<nav>Home</nav><div data-pricing-loading></div>";
        await dom.happyDOM.whenAsyncComplete();
        expect(notice.parentNode).toBe(root.querySelector("[data-pricing-loading]"));
        expect(notice.textContent).not.toContain("Home");
        slow();
        expect(notice.querySelector(":scope > button")?.hasAttribute("hidden")).toBe(false);
        root.querySelector("[data-pricing-loading]")!.outerHTML = "<main data-pricing-page><div data-pricing-loading></div></main>";
        await dom.happyDOM.whenAsyncComplete();
        expect(root.querySelector(".pricing-amount")?.textContent).toBe("¥606.62");
        listeners.get("starai:startup-load-failure")!({ detail: { status: 503 } });
        expect(notice.textContent).toContain("启动资源加载失败");
        root.querySelector("main")!.innerHTML = "<article>Loaded</article>";
        await dom.happyDOM.whenAsyncComplete();
        expect(notice.isConnected).toBe(false);
        expect(listeners.size).toBe(0);
        expect(root.textContent).toBe("HomeLoaded");
    } finally {
        await dom.happyDOM.abort();
    }
});

test("a route change or an error page dismisses a pending quote", async () => {
    for (const navigate of [true, false]) {
        const { dom, document, listeners } = openPage("/pricing?audience=team&months=3");
        try {
            const root = document.getElementById("root")!;
            root.innerHTML = "<div data-pricing-loading></div>";
            await dom.happyDOM.whenAsyncComplete();
            if (navigate) {
                dom.history.replaceState(null, "", "/home");
                root.append(document.createElement("nav"));
            } else {
                root.innerHTML = "<main data-route-error role=alert>Could not load</main>";
            }
            await dom.happyDOM.whenAsyncComplete();
            expect(document.getElementById("boot-recovery")).toBeNull();
            expect(listeners.size).toBe(0);
        } finally {
            await dom.happyDOM.abort();
        }
    }
});

test("the first price uses the selected currency, language, audience and billing period", async () => {
    const { dom, document } = openPage("/pricing/?months=1&currency=USD", catalog, "en-US");
    try {
        expect(document.querySelectorAll("article")).toHaveLength(2);
        expect(document.querySelector(".pricing-periods [aria-pressed=true]")?.textContent).toBe("Monthly");
        expect(document.querySelector(".pricing-amount")?.textContent).toBe("$28.89");
        expect(document.querySelector(".pricing-price-row span")?.textContent).toBe("/ mo");
    } finally {
        await dom.happyDOM.abort();
    }
});

test("never show an unrelated, disabled or malformed quote", async () => {
    for (const [url, data] of [
        ["/membership", catalog],
        ["/", catalog],
        ["/pricing?purchase=credits", catalog],
        ["/pricing?audience=home", catalog],
        ["/pricing", "{"],
        ["/pricing", catalog.replace('"enabled":true', '"enabled":false')],
        ["/pricing", catalog.replace("60662", "-1")],
    ]) {
        const { dom, document } = openPage(url, data);
        try {
            expect(document.querySelector("article")).toBeNull();
            expect(document.getElementById("boot-recovery")?.hasAttribute("data-prices")).toBe(false);
        } finally {
            await dom.happyDOM.abort();
        }
    }
});
