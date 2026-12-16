import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "https://canvas.example/pricing?audience=team&months=3" });
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    SVGElement: dom.SVGElement,
    Element: dom.Element,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
}))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App } = await import("antd");
const { MemoryRouter } = await import("react-router");
const { QueryClientProvider, focusManager } = await import("@tanstack/react-query");
const { appQueryClient: client } = await import("../../src/lib/query-client");
const { useModelCatalogStore } = await import("../../src/stores/use-model-catalog-store");
const { i18n } = await import("../../src/i18n");
const { default: MembershipPage } = await import("../../src/pages/membership");
const { AuthSessionHydrator } = await import("../../src/components/auth/auth-session-hydrator");
const { invalidateAuthSessionCache } = await import("../../src/services/api/auth");
const { publicPlansQuery, prefetchPublicPlans } = await import("../../src/pages/membership/catalog");
const { BannerAnnouncementsSlider } = await import("../../src/components/layout/banner-announcements-slider");
const { apiClient } = await import("../../src/services/api/request");
const { useUserStore } = await import("../../src/stores/use-user-store");
import type { MembershipPlan } from "../../src/services/api/membership";
import type { TeamSummary } from "../../src/services/api/teams";

afterAll(() => dom.happyDOM.abort());

const plan: MembershipPlan = {
    id: "team-creator",
    family: "creator",
    name: "团队创作套餐",
    description: "",
    version: 1,
    enabled: true,
    sortOrder: 1,
    currency: "CNY",
    monthlyAmountFen: 10000,
    quarterlyAmountFen: 27000,
    annualAmountFen: 96000,
    monthlyCreditsMicrocredits: 1_000_000_000,
    creditsAtPurchase: true,
    concurrentTasks: 2,
    storageBytes: 0,
    creditGraceDays: 0,
    monthlyProductId: "team-month",
    quarterlyProductId: "team-quarter",
    annualProductId: "team-year",
};
const owner: TeamSummary = { id: "owned-company", name: "创作公司", ownerUserId: "buyer", role: "owner", membershipId: "owner-membership" };
const createdAt = "2026-11-17T10:47:32+08:00";

async function waitFor(check: () => boolean, attempts = 80) {
    for (let attempt = 0; attempt < attempts && !check(); attempt++) {
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    }
    expect(check()).toBe(true);
}

function button(scope: ParentNode, label: string) {
    const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label || node.textContent?.replace(/\s/g, "") === label.replace(/\s/g, ""));
    expect(found, `button ${label}`).toBeDefined();
    return found!;
}

async function renderPricing(
    options: { companies?: TeamSummary[]; failure?: "teams" | "seats" | "network" | "plans" | "session" | "bundle"; usdCnyRate?: string; teamId?: string; recheckOwner?: boolean; pendingOrder?: boolean; bundle?: "full" | "partial" | "guest" } = {},
) {
    const previousStore = useUserStore.getState();
    const previousAdapter = apiClient.defaults.adapter;
    const buyer = { id: "buyer", username: "buyer", displayName: "采购用户", role: "user", status: "active", createdAt, updatedAt: createdAt } as const;
    const features = { ...previousStore.features, teamsEnabled: true };
    const restoreSession = options.failure === "session" || options.failure === "bundle" || Boolean(options.bundle);
    useUserStore.setState({ hydrated: !restoreSession, user: restoreSession ? null : buyer, features });
    await i18n.changeLanguage("zh-CN");
    let failure = options.failure;
    const requests: string[] = [];
    const sessionReads: { include?: string; timeout?: number }[] = [];
    let finishTeams!: () => void;
    const pendingTeams = new Promise<void>((resolve) => {
        finishTeams = resolve;
    });
    const unexpected: string[] = [];
    const orders: Record<string, unknown>[] = [];
    apiClient.defaults.adapter = async (request) => {
        const path = request.url!;
        requests.push(path);
        if (path === "/auth/session") sessionReads.push({ include: request.params?.include, timeout: request.timeout });
        if ((failure === "network" && ["/teams", "/payments/providers", "/model-catalog"].includes(path)) || (path === "/auth/session" && (failure === "session" || (failure === "bundle" && request.params?.include)))) {
            throw Object.assign(new Error("request timed out"), { code: "ECONNABORTED", isAxiosError: true });
        }
        const response = (data: unknown, code = 0, msg = "") => ({ status: 200, statusText: "OK", config: request, headers: {}, data: { code, data, msg } });
        switch (path) {
            case "/banner-announcements":
                return response({ banners: [] });
            case "/auth/session": {
                if (failure !== "bundle" && request.params?.include !== "team-pricing") unexpected.push("missing team-pricing");
                const teamPricing = options.bundle && {
                    teams: [owner],
                    ...(options.bundle !== "partial" && {
                        paymentProviders: { providers: [{ id: "alipay-page-pay", name: "支付宝", enabled: true, pluginEnabled: true, configured: true, settlementCurrency: "CNY", paymentMethods: null }] },
                        modelCatalog: { source: "system", channels: [] },
                    }),
                };
                return response({ user: options.bundle === "guest" ? null : buyer, features, teamPricing });
            }
            case "/public/membership-plans":
                return failure === "plans" ? response(null, 503, "公开方案读取失败") : response({ plans: [plan], usdCnyRate: options.usdCnyRate });
            case "/membership":
                return response({ plans: [plan], subscriptions: [], lots: [], active: null });
            case "/model-catalog":
                return response({ source: "system", channels: [] });
            case "/teams":
                if (options.recheckOwner) await pendingTeams;
                return failure === "teams" ? response(null, 500, "公司列表读取失败") : response(options.companies ?? []);
            case "/teams/owned-company/seats":
                return failure === "seats" ? response(null, 500, "席位读取失败") : response({ capacity: 0, used: 4, grants: [] });
            case "/payments/providers":
                return response({
                    providers:
                        options.usdCnyRate !== undefined
                            ? [{ id: "test-usd", name: "PayPal", enabled: true, pluginEnabled: true, configured: true, settlementCurrency: "USD", methods: [] }]
                            : [{ id: "test-provider", name: "测试支付宝", enabled: true, pluginEnabled: true, configured: true, settlementCurrency: "CNY", methods: [{ id: "alipay", name: "支付宝" }] }],
                });
            case "/payments/topup-orders": {
                const input = JSON.parse(request.data);
                orders.push(input);
                if (options.pendingOrder) {
                    return response({
                        order: {
                            id: "test-order",
                            productName: plan.name,
                            productKind: "membership",
                            status: "pending",
                            checkout: { mode: "qr_code", value: "https://canvas.example/test-order.png" },
                            amountFen: input.expectedAmountFen,
                            currency: "CNY",
                            expiresAt: new Date(Date.now() + 60_000).toISOString(),
                        },
                    });
                }
                return response({
                    order: { id: "test-order", productName: plan.name, productKind: "membership", status: "closed", checkout: { mode: "" }, amountFen: input.expectedAmountFen, currency: "CNY", teamId: input.teamId, seatCount: input.seatCount },
                });
            }
            default:
                unexpected.push(path);
                throw new Error(`Unexpected request ${path}`);
        }
    };
    if (options.recheckOwner) client.setQueryData(["teams", "buyer", "list"], [owner], { updatedAt: 1 });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const mount = () =>
        act(async () =>
            root.render(
                <MemoryRouter initialEntries={["/pricing?audience=team&months=3" + (options.teamId ? "&teamId=" + options.teamId : "")]}>
                    <QueryClientProvider client={client}>
                        <App>
                            {restoreSession ? (
                                <AuthSessionHydrator sessionOptional>
                                    <MembershipPage />
                                </AuthSessionHydrator>
                            ) : (
                                <MembershipPage />
                            )}
                        </App>
                    </QueryClientProvider>
                </MemoryRouter>,
            ),
        );
    await mount();
    const card = () => host.querySelector<HTMLElement>(`[data-plan="${plan.id}"]`)!;
    return {
        reopen: async () => {
            await act(async () => root.render(null));
            await mount();
        },
        host,
        card,
        requests,
        sessionReads,
        orders,
        finishTeams,
        recover: () => {
            failure = undefined;
        },
        buy: () => button(card(), i18n.t("creator.buySeats")),
        close: async () => {
            await act(async () => root.unmount());
            if (restoreSession) invalidateAuthSessionCache();
            client.clear();
            useModelCatalogStore.setState({ status: "idle" });
            host.remove();
            useUserStore.setState(previousStore);
            apiClient.defaults.adapter = previousAdapter;
            expect(unexpected).toEqual([]);
            expect(requests.filter((path) => path === "/membership")).toHaveLength(options.failure === "plans" ? 1 : 0);
        },
    };
}

function attachPlans(text: string) {
    const script = document.createElement("script");
    script.type = "application/json";
    script.id = "public-membership-plans";
    script.textContent = text;
    document.head.append(script);
    return script;
}

test("slow session preloading and banner mounts leave a successful quote alone until the page reopens", async () => {
    const script = attachPlans(JSON.stringify({ plans: [{ ...plan, quarterlyAmountFen: 26000 }], usdCnyRate: "7" }));
    await prefetchPublicPlans();
    expect(script.isConnected).toBe(true);
    expect(client.getQueryState(publicPlansQuery.queryKey)).toBeUndefined();
    const page = await renderPricing();
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
        await waitFor(() => Boolean(page.card()));
        const quote = client.getQueryData(publicPlansQuery.queryKey)!;
        const updatedAt = Date.now() - 26_000;
        await act(async () => {
            client.setQueryData(publicPlansQuery.queryKey, quote, { updatedAt });
            await prefetchPublicPlans();
        });
        for (const path of ["/pricing", "/membership/"]) {
            const creatorMcpEnabled = path === "/membership/";
            await act(async () => useUserStore.setState((state) => ({ features: { ...state.features, creatorMcpEnabled } })));
            await act(async () =>
                root.render(
                    <MemoryRouter key={path} initialEntries={[path]}>
                        <QueryClientProvider client={client}>
                            <BannerAnnouncementsSlider />
                        </QueryClientProvider>
                    </MemoryRouter>,
                ),
            );
            expect(host.textContent).toContain(plan.name);
            expect(Boolean(host.querySelector('button[aria-label*="Claude Code"]'))).toBe(creatorMcpEnabled);
            expect(page.requests).not.toContain("/public/membership-plans");
            expect(client.getQueryState(publicPlansQuery.queryKey)?.dataUpdatedAt).toBe(updatedAt);
        }
        await page.reopen();
        await waitFor(() => page.card().textContent?.includes("540.00") ?? false);
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
        expect(page.orders).toHaveLength(0);
    } finally {
        await act(async () => root.unmount());
        await page.close();
    }
});

test("the initial catalog is consumed once and a later refresh reads current server prices", async () => {
    const script = attachPlans(JSON.stringify({ plans: [{ ...plan, quarterlyAmountFen: 26000 }], usdCnyRate: "7" }));
    const page = await renderPricing();
    try {
        await waitFor(() => !!page.card());
        expect(page.card().textContent).toContain("520.00");
        expect(script.isConnected).toBe(false);
        expect(page.requests).not.toContain("/public/membership-plans");
        await act(async () => {
            await client.invalidateQueries({ queryKey: publicPlansQuery.queryKey });
        });
        await waitFor(() => page.card().textContent?.includes("540.00") ?? false);
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

test("an invalid document catalog cannot supply a checkout price", async () => {
    const script = attachPlans(JSON.stringify({ plans: [{ ...plan, quarterlyAmountFen: -1 }], usdCnyRate: "7" }));
    const page = await renderPricing();
    try {
        await waitFor(() => !!page.card());
        expect(script.isConnected).toBe(false);
        expect(page.card().textContent).toContain("540.00");
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

test("one retry restores an interrupted login, company, seats, payment and model data without a page reload", async () => {
    attachPlans(JSON.stringify({ plans: [plan], usdCnyRate: "7" }));
    const page = await renderPricing({ companies: [owner], failure: "session" });
    try {
        await waitFor(() => Boolean(page.card() && page.host.querySelector('[role="alert"]')));
        expect(page.host.textContent).toContain(i18n.t("auth.login.sessionUnavailable"));
        expect(button(page.card(), i18n.t("creator.login")).disabled).toBe(true);
        expect(page.requests).toEqual(["/auth/session", "/auth/session"]);
        expect(page.host.querySelector('a[href="/teams"]')).toBeNull();
        await act(async () => {
            client.setQueryData(publicPlansQuery.queryKey, client.getQueryData(publicPlansQuery.queryKey), { updatedAt: Date.now() - 26_000 });
        });
        page.recover();
        await act(async () => button(page.host, i18n.t("common.retry")).click());
        // 首次恢复还需动态加载工作区、画布与存储模块。
        await waitFor(() => Boolean(page.host.textContent?.includes("支付宝") && page.host.textContent.includes(owner.name) && !page.buy().disabled), 400);
        expect(page.host.querySelector('[role="alert"]')).toBeNull();
        expect(page.requests.filter((path) => path === "/auth/session")).toHaveLength(3);
        for (const path of ["/model-catalog", "/teams", "/teams/owned-company/seats", "/payments/providers"]) {
            expect(page.requests.filter((url) => url === path)).toHaveLength(1);
        }
        expect(page.requests).not.toContain("/public/membership-plans");
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

test("a stalled bundle retries once without pricing and restores each standalone read", async () => {
    const page = await renderPricing({ companies: [owner], failure: "bundle" });
    try {
        await waitFor(() => Boolean(page.card() && page.host.textContent?.includes(owner.name) && !page.buy().disabled), 400);
        expect(page.sessionReads).toEqual([
            { include: "team-pricing", timeout: 15_000 },
            { include: undefined, timeout: 15_000 },
        ]);
        for (const path of ["/model-catalog", "/teams", "/teams/owned-company/seats", "/payments/providers"]) {
            expect(page.requests.filter((url) => url === path)).toHaveLength(1);
        }
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

for (const bundle of ["full", "partial"] as const) {
    test(`a ${bundle} session bundle reads only missing data and always checks company seats`, async () => {
        const page = await renderPricing({ bundle });
        try {
            await waitFor(() => Boolean(page.card() && page.host.textContent?.includes(owner.name) && !page.buy().disabled));
            expect(page.requests.filter((path) => path === "/auth/session")).toHaveLength(1);
            expect(page.requests).not.toContain("/teams");
            expect(page.requests.filter((path) => path === "/teams/owned-company/seats")).toHaveLength(1);
            for (const path of ["/payments/providers", "/model-catalog"]) {
                expect(page.requests.filter((url) => url === path)).toHaveLength(bundle === "full" ? 0 : 1);
            }
            expect(client.getQueryData(["purchase-methods", "buyer"])).toMatchObject({ providers: [{ methods: [{ id: "alipay" }] }] });
            expect(client.getQueryData(["pricing-model-catalog", null])).toBeUndefined();
        } finally {
            await page.close();
        }
    });
}

test("a guest session ignores private bundle fields and restores only the guest catalog", async () => {
    const page = await renderPricing({ bundle: "guest" });
    try {
        await waitFor(() => useUserStore.getState().hydrated && !!page.card());
        expect(client.getQueryData(["pricing-model-catalog", null])).toEqual({ source: "system", channels: [] });
        expect(client.getQueryData(["pricing-model-catalog", "buyer"])).toBeUndefined();
        expect(client.getQueriesData({ queryKey: ["teams"] }).every(([, data]) => data === undefined)).toBe(true);
        expect(client.getQueriesData({ queryKey: ["purchase-methods"] }).every(([, data]) => data === undefined)).toBe(true);
        for (const path of ["/teams", "/teams/owned-company/seats", "/payments/providers", "/model-catalog"]) expect(page.requests).not.toContain(path);
    } finally {
        await page.close();
    }
});

test("an account change removes the previous checkout and stops its pending order poll", async () => {
    const page = await renderPricing({ companies: [owner], pendingOrder: true });
    try {
        await waitFor(() => Boolean(page.card() && !page.buy().disabled));
        await act(async () => page.buy().click());
        const code = () => document.querySelector('.payment-checkout-code img[src="https://canvas.example/test-order.png"]');
        await waitFor(() => Boolean(code()));
        const buyer = useUserStore.getState().user!;
        await act(async () => useUserStore.getState().setHydrated(false));
        expect(code()).toBeNull();
        await act(async () => useUserStore.setState({ hydrated: true, user: { ...buyer, id: "next-buyer" } }));
        await waitFor(() => Boolean(page.card() && page.host.textContent?.includes("支付宝")));
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 4100)));
        expect(code()).toBeNull();
        expect(page.requests.filter((path) => path.startsWith("/payments/topup-orders"))).toEqual(["/payments/topup-orders"]);
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
    } finally {
        await page.close();
    }
}, 12_000);

test("empty companies show create-team and payment choices while buying stays disabled", async () => {
    const page = await renderPricing();
    try {
        await waitFor(() => Boolean(page.card() && page.host.querySelector('a[href="/teams"]')));
        expect(page.host.querySelector('a[href="/teams"]')?.textContent).toBe(i18n.t("creator.newCompany"));
        await waitFor(() => page.host.textContent!.includes("支付宝"));
        expect(page.host.querySelector(`[aria-label="${i18n.t("creator.method")}"]`)).not.toBeNull();
        expect(page.buy().disabled).toBe(true);
        await act(async () => page.buy().click());
        expect(page.orders).toEqual([]);
        expect(page.requests.some((path) => path.endsWith("/seats"))).toBe(false);
    } finally {
        await page.close();
    }
});

test("simultaneous timeouts share a recovery action and do not replay a purchase or reload valid plans", async () => {
    const page = await renderPricing({ companies: [owner], failure: "network" });
    try {
        const stalled = ["/teams", "/payments/providers", "/model-catalog"];
        await waitFor(() => Boolean(page.card() && page.host.querySelector('[role="alert"]')?.textContent?.includes(i18n.t("creator.method"))));
        expect(page.buy().disabled).toBe(true);
        expect(page.host.querySelector('a[href="/teams"]')).toBeNull();
        expect(page.host.textContent!.match(/连接等待超时，请重试/g)).toHaveLength(1);
        for (const path of stalled) expect(page.requests.filter((url) => url === path)).toHaveLength(2);
        useModelCatalogStore.setState({ status: "error" });
        page.recover();
        await act(async () => button(page.host, i18n.t("common.retry")).click());
        await waitFor(() => !page.buy().disabled && !page.host.querySelector('[role="alert"]'));
        await waitFor(() => useModelCatalogStore.getState().status === "ready");
        for (const path of stalled) expect(page.requests.filter((url) => url === path)).toHaveLength(3);
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

test("returning to the page recovers stalled reads without refreshing successful plans", async () => {
    const page = await renderPricing({ companies: [owner], failure: "network" });
    try {
        await waitFor(() => Boolean(page.host.querySelector('[role="alert"]')?.textContent?.includes(i18n.t("creator.method"))));
        page.recover();
        await act(async () => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
        });
        await waitFor(() => Boolean(page.card() && !page.buy().disabled && !page.host.querySelector('[role="alert"]')));
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(1);
        expect(page.orders).toHaveLength(0);
    } finally {
        focusManager.setFocused(undefined);
        await page.close();
    }
});

test("an inaccessible team link never switches to the first owned company to buy", async () => {
    const page = await renderPricing({ companies: [owner], teamId: "inaccessible" });
    try {
        await waitFor(() => Boolean(page.card() && page.host.textContent!.includes("支付宝") && page.host.querySelector(".pricing-team-settings .ant-select")));
        expect(page.requests.some((path) => path.endsWith("/seats"))).toBe(false);
        expect(page.buy().disabled).toBe(true);
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

test("a known owner cannot buy from stale data while access is being rechecked", async () => {
    const page = await renderPricing({ recheckOwner: true, companies: [{ ...owner, role: "member" }] });
    try {
        await waitFor(() => Boolean(page.card() && page.host.textContent!.includes("支付宝") && page.requests.includes("/teams/owned-company/seats")));
        expect(page.buy().disabled).toBe(true);
        await act(async () => page.buy().click());
        expect(page.orders).toHaveLength(0);
        await act(async () => page.finishTeams());
        await waitFor(() => Boolean(page.host.querySelector('a[href="/teams"]')));
        expect(page.buy().disabled).toBe(true);
    } finally {
        await page.close();
    }
});

test("only a failed public catalog reads the authenticated plans and keeps recovery visible", async () => {
    const page = await renderPricing({ failure: "plans", companies: [owner] });
    try {
        await waitFor(() => Boolean(page.card() && page.host.textContent!.includes("公开方案读取失败") && !page.buy().disabled));
        expect(page.requests.indexOf("/membership")).toBeGreaterThan(page.requests.indexOf("/public/membership-plans"));
        page.recover();
        await act(async () => button(page.host, i18n.t("common.retry")).click());
        await waitFor(() => Boolean(page.card() && !page.host.textContent!.includes("公开方案读取失败") && !page.buy().disabled));
        expect(page.requests.filter((path) => path === "/public/membership-plans")).toHaveLength(2);
        expect(page.orders).toHaveLength(0);
    } finally {
        await page.close();
    }
});

for (const usdCnyRate of ["7.2", ""]) {
    test(`foreign payment method uses the published rate and blocks missing rates (${usdCnyRate || "empty"})`, async () => {
        const page = await renderPricing({ companies: [owner], usdCnyRate });
        try {
            await waitFor(() => Boolean(page.card() && page.host.textContent!.includes("PayPal") && page.requests.some((path) => path.endsWith("/seats"))));
            if (usdCnyRate) await waitFor(() => !page.buy().disabled);
            expect(page.buy().disabled).toBe(!usdCnyRate);
            expect(page.requests).not.toContain("/payments/settings");
            expect(page.orders).toHaveLength(0);
        } finally {
            await page.close();
        }
    });
}

test("owner seats and selected quarterly offer reach checkout with the displayed total", async () => {
    const page = await renderPricing({ companies: [{ ...owner, id: "member-company", role: "member" }, owner] });
    try {
        await waitFor(() => Boolean(page.card()) && !page.buy().disabled);
        expect(page.host.textContent).toContain(i18n.t("creator.capacity", { capacity: 0, used: 4 }));
        expect(page.requests).toContain("/teams/owned-company/seats");
        expect(page.host.textContent).toContain(owner.name);
        const seatInput = page.card().querySelector<HTMLInputElement>(`input[aria-label="${i18n.t("creator.seatCount")}"]`)!;
        expect(seatInput.value).toBe("4");
        const periods = page.host.querySelector(`[role="group"][aria-label="${i18n.t("creator.billingPeriod")}"]`)!;
        const quarter = [...periods.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.includes(i18n.t("creator.quarter")))!;
        const month = [...periods.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.includes(i18n.t("creator.month")))!;
        expect(quarter.getAttribute("aria-pressed")).toBe("true");
        await act(async () => month.click());
        expect(month.getAttribute("aria-pressed")).toBe("true");
        await act(async () => quarter.click());
        expect(quarter.getAttribute("aria-pressed")).toBe("true");
        await act(async () => button(page.card(), i18n.t("creator.addSeat")).click());
        expect(seatInput.value).toBe("5");
        expect(page.card().textContent).toContain("1,350");
        await act(async () => page.buy().click());
        await waitFor(() => page.orders.length === 1);
        expect(page.orders[0]).toMatchObject({ productId: "team-quarter", providerId: "test-provider", method: "alipay", expectedAmountFen: 135000, teamId: owner.id, seatCount: 5 });
        expect(page.orders[0].idempotencyKey).toBeString();
    } finally {
        await page.close();
    }
});

for (const failure of ["teams", "seats"] as const) {
    test(`${failure} failure remains distinct from empty data and retry restores purchase`, async () => {
        const page = await renderPricing({ companies: [owner], failure });
        const message = failure === "teams" ? "公司列表读取失败" : "席位读取失败";
        try {
            await waitFor(() => page.host.textContent!.includes(message) && Boolean(page.card()));
            expect(page.buy().disabled).toBe(true);
            expect(page.host.querySelector('a[href="/teams"]')).toBeNull();
            const error = [...page.host.querySelectorAll<HTMLElement>('[role="alert"]')].find((node) => node.textContent?.includes(message));
            expect(error).toBeDefined();
            const retry = button(error!, i18n.t("common.retry"));
            expect(retry.disabled).toBe(false);
            page.recover();
            await act(async () => retry.click());
            await waitFor(() => !page.buy().disabled);
            expect(page.host.textContent).not.toContain(message);
            const failedPath = failure === "teams" ? "/teams" : "/teams/owned-company/seats";
            expect(page.requests.filter((path) => path === failedPath)).toHaveLength(2);
            await act(async () => page.buy().click());
            await waitFor(() => page.orders.length === 1);
            expect(page.orders[0]).toMatchObject({ productId: "team-quarter", expectedAmountFen: 108000, teamId: owner.id, seatCount: 4 });
        } finally {
            await page.close();
        }
    });
}
