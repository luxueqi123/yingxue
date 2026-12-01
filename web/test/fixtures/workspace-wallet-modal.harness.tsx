import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { WalletHistoryEntry, WalletHistoryType, WalletSummary } from "../../src/services/api/wallet";

const dom = new Window({ url: "https://canvas.example/" });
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
})) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App } = await import("antd");
const { MemoryRouter } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { WorkspaceWalletModal } = await import("../../src/components/layout/workspace-wallet-modal");
const { apiClient } = await import("../../src/services/api/request");
const { useUserStore } = await import("../../src/stores/use-user-store");

afterAll(() => dom.happyDOM.abort());

type WalletRequest = {
    type: WalletHistoryType;
    page: number;
    reply: (entries: WalletHistoryEntry[], total?: number) => void;
    fail: (message: string) => void;
};
const createdAt = "2026-11-17T10:47:32+08:00";
const billing: WalletHistoryEntry = {
    id: "billing",
    type: "billing",
    billingOrderId: "billing",
    billingStatus: "settled",
    reservedMicrocredits: 11_666,
    chargedMicrocredits: 3_904,
    refundedMicrocredits: 7_762,
    createdAt,
};
const income: WalletHistoryEntry = {
    id: "income",
    type: "payment_topup",
    amountMicrocredits: 1_000_000,
    paymentProviderId: "wechat-native",
    paymentProviderName: "微信支付",
    createdAt,
};

const signedInUser = { id: "wallet-user", username: "wallet", displayName: "wallet", status: "active", role: "user", createdAt, updatedAt: createdAt } as const;

async function renderWallet(initialTab: "income" | "history" | "membership" | "topup" = "history", productResponseGate?: Promise<void>, checkout?: { usdCnyRate: string | null }) {
    const requests: WalletRequest[] = [];
    const reads: string[] = [];
    apiClient.defaults.adapter = async (request) => {
        reads.push(request.url ?? "");
        const response = (data: unknown) => ({ status: 200, statusText: "OK", headers: {}, config: request, data: { code: 0, data } });
        if (request.url === "/wallet") {
            return new Promise((resolve, reject) => {
                requests.push({
                    type: request.params.type,
                    page: request.params.page,
                    reply: (entries, total = entries.length) =>
                        resolve(
                            response({
                                account: { userId: "member", availableMicrocredits: 1_000_000, reservedMicrocredits: 0, version: 1, createdAt, updatedAt: createdAt },
                                entries,
                                total,
                                page: request.params.page,
                                pageSize: request.params.pageSize,
                                policy: { signupBonusMicrocredits: 0, checkinBonusMicrocredits: 0, checkedInToday: false },
                            } satisfies WalletSummary),
                        ),
                    fail: (message) => reject(new Error(message)),
                });
            });
        }
        switch (request.url) {
            case "/membership":
                return response({ plans: [], active: null, subscriptions: [], lots: [] });
            case "/payments/products":
                await productResponseGate;
                return response({ products: checkout ? [{ id: "credits", name: "积分充值", kind: "credits", currency: "CNY", amountFen: 1000, creditsMicrocredits: 1000000000, enabled: true, canPurchase: true }] : [] });
            case "/payments/providers":
                return response({
                    providers: checkout
                        ? [
                              { id: "epay", name: "支付", paymentMethods: ["alipay", "wxpay"], enabled: true, configured: true, pluginEnabled: true },
                              { id: "paypal-checkout", name: "PayPal", methods: [], settlementCurrency: "USD", enabled: true, configured: true, pluginEnabled: true },
                          ]
                        : [],
                });
            case "/payments/settings":
                if (checkout?.usdCnyRate === null) throw new Error("exchange settings unavailable");
                return response({ settings: { defaultCurrency: "CNY", usdCnyRate: checkout?.usdCnyRate ?? "" } });
            case "/resources/storage-grants":
                return response({ grants: [] });
            case "/resources/storage-usage":
                return response({ usage: { usedBytes: 0, totalBytes: 1024 ** 3, baseBytes: 1024 ** 3, purchasedBytes: 0, overLimit: false, readOnly: false } });
            default:
                throw new Error(`Unexpected request ${request.url}`);
        }
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
        root.render(
            <MemoryRouter>
                <QueryClientProvider client={queryClient}>
                    <App>
                        <WorkspaceWalletModal open initialTab={initialTab} onClose={() => {}} />
                    </App>
                </QueryClientProvider>
            </MemoryRouter>,
        );
    });
    return {
        requests,
        reads,
        close: async () => {
            await act(async () => root.unmount());
            queryClient.clear();
            host.remove();
        },
    };
}

async function clickButton(label: string) {
    const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.replace(/\s/g, "") === label || item.getAttribute("aria-label") === label);
    expect(button).toBeDefined();
    expect(button!.disabled).toBe(false);
    await act(async () => button!.click());
}

test("shop requests payment options on the recharge tab and skips exchange settings without foreign options", async () => {
    useUserStore.setState({ user: signedInUser });
    const products = Promise.withResolvers<void>();
    const modal = await renderWallet("membership", products.promise);
    try {
        expect(modal.reads.filter((url) => url.startsWith("/payments/"))).toEqual([]);
        await clickButton("无限卡限时套餐");
        expect(modal.reads.filter((url) => url.startsWith("/payments/"))).toEqual([]);
        await clickButton("积分充值");
        expect(modal.reads.filter((url) => url.startsWith("/payments/")).sort()).toEqual(["/payments/products", "/payments/providers"]);
        expect(modal.reads).not.toContain("/payments/settings");
    } finally {
        await act(async () => products.resolve());
        await modal.close();
        useUserStore.setState({ user: null });
    }
});

test.each([
    ["7.2", true],
    [null, false],
] as const)("foreign checkout uses the settlement quote, while domestic methods remain available (rate %s)", async (usdCnyRate, convertible) => {
    useUserStore.setState({ user: signedInUser });
    const modal = await renderWallet("topup", undefined, { usdCnyRate });
    try {
        const find = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button[role=radio]")].find((button) => button.textContent?.includes(name));
        for (let i = 0; i < 35 && (!find("PayPal") || !modal.reads.includes("/payments/settings") || (convertible && find("PayPal")?.disabled)); i++) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
            });
        }
        expect(find("支付宝")?.disabled).toBe(false);
        expect(find("微信支付")?.disabled).toBe(false);
        expect(find("PayPal")?.disabled).toBe(!convertible);
        if (convertible) {
            await act(async () => find("PayPal")!.click());
            expect(document.body.textContent).toContain("$1.39");
        }
        expect(modal.reads).not.toContain("/payments/topup-orders");
    } finally {
        await modal.close();
        useUserStore.setState({ user: null });
    }
});

test("income sits before expenses, paginates separately and ignores late responses from the other tab", async () => {
    const modal = await renderWallet();
    try {
        const categories = [...document.querySelectorAll(".workspace-wallet-tabs button")].map((item) => item.textContent);
        expect(categories).toEqual(["会员方案", "无限卡限时套餐", "积分充值"]);
        const labels = [...document.querySelectorAll(".workspace-wallet-actions button")].map((item) => item.textContent);
        expect(labels.indexOf("充值记录") + 1).toBe(labels.indexOf("积分消耗历史"));
        expect(modal.requests[0]).toMatchObject({ type: "expenses", page: 1 });
        await act(async () => modal.requests[0]!.reply([billing], 21));
        expect(document.body.textContent).toContain("实际消耗 0.003904 积分");
        await clickButton("下一页");
        expect(modal.requests[1]).toMatchObject({ type: "expenses", page: 2 });

        await clickButton("充值记录");
        expect(modal.requests[2]).toMatchObject({ type: "income", page: 1 });
        expect(document.body.textContent).not.toContain("实际消耗 0.003904 积分");
        await act(async () => modal.requests[2]!.reply([income], 21));
        expect(document.body.textContent).toContain("充值渠道：微信支付");
        expect(document.body.textContent).toContain("第 1 / 2 页");
        await act(async () => modal.requests[1]!.reply([{ ...billing, note: "过期消费响应" }], 41));
        expect(document.body.textContent).not.toContain("过期消费响应");
        expect(document.body.textContent).toContain("充值渠道：微信支付");

        await clickButton("下一页");
        expect(modal.requests[3]).toMatchObject({ type: "income", page: 2 });
        await act(async () => modal.requests[3]!.reply([{ ...income, id: "redeem", type: "redeem" }], 21));
        expect(document.body.textContent).toContain("兑换码充值");
        expect(document.body.textContent).toContain("第 2 / 2 页");

        await clickButton("积分消耗历史");
        expect(modal.requests[4]).toMatchObject({ type: "expenses", page: 1 });
        expect(document.body.textContent).not.toContain("兑换码充值");
        await act(async () => modal.requests[4]!.reply([]));
        expect(document.body.textContent).toContain("提交生成任务后，消费与结算记录会显示在这里。");
        expect(document.body.textContent).not.toContain("还没有充值记录");
    } finally {
        await modal.close();
    }
});

test("opening income directly uses its own empty state and retry filter", async () => {
    const modal = await renderWallet("income");
    try {
        expect(modal.requests[0]).toMatchObject({ type: "income", page: 1 });
        expect(document.querySelector('.workspace-wallet-actions button[aria-pressed="true"]')?.textContent).toBe("充值记录");
        await act(async () => modal.requests[0]!.fail("充值历史暂时无法读取"));
        expect(document.body.textContent).toContain("充值历史暂时无法读取");
        expect(document.body.textContent).not.toContain("还没有充值记录");
        await clickButton("重试");
        expect(modal.requests[1]).toMatchObject({ type: "income", page: 1 });
        await act(async () => modal.requests[1]!.reply([]));
        expect(document.body.textContent).toContain("还没有充值记录");
        expect(document.body.textContent).not.toContain("充值历史暂时无法读取");
        expect(document.body.textContent).not.toContain("提交生成任务后，消费与结算记录会显示在这里。");
    } finally {
        await modal.close();
    }
});
