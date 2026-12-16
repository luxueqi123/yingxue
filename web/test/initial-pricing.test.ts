import { beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { Window } from "happy-dom";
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

beforeAll(async () => {
    const inline = await buildPricingBootstrap(web);
    initial = inline.match(/<script>([\s\S]+)<\/script>/)![1];
    expect(initial).not.toContain("import(");
    expect(initial).not.toContain("fetch(");
    expect(initial).not.toContain("/api/");
}, 30000);

function openPage(path: string, data = catalog, locale = "zh-CN") {
    const dom = new Window({ url: "https://canvas.example" + path });
    const { document, location, localStorage } = dom;
    localStorage.setItem(INTERFACE_LOCALE_KEY, JSON.stringify({ state: { locale } }));
    const node = document.createElement("script");
    node.type = "application/json";
    node.id = "public-membership-plans";
    node.textContent = data;
    document.head.append(node);
    const start = html.indexOf('<div id="root">');
    document.body.innerHTML = html.slice(start, html.indexOf("<script>", start));
    let timer: () => void;
    const listeners = new Map<string, (event: { detail: { status: number } }) => void>();
    const scope = {
        document,
        location,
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
        expect(notice.querySelectorAll("button")).toHaveLength(1);
        expect(notice.querySelector("button")?.hidden).toBe(true);
        expect(node.isConnected).toBe(true);
        expect(document.getElementById("root")?.childNodes).toHaveLength(0);
        slow();
        expect(notice.querySelector("button")?.hidden).toBe(false);
        expect(notice.querySelector(".pricing-amount")?.textContent).toBe("¥606.62");
        document.getElementById("root")!.innerHTML = "<main data-pricing-page></main>";
        await dom.happyDOM.whenAsyncComplete();
        expect(notice.isConnected).toBe(false);
        expect(node.textContent).toBe(catalog);
    } finally {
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
        expect(notice.querySelector("nav")).toBeNull();
        slow();
        expect(notice.querySelector("button")?.hidden).toBe(false);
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
        expect(document.querySelector(".pricing-banner")?.textContent).toContain("Monthly");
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
