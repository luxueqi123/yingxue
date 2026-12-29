import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Input, Skeleton } from "antd";
import { ChevronDown, ChevronLeft, ChevronRight, CircleAlert, HardDrive, History, Infinity, RefreshCw, TicketCheck } from "lucide-react";
import { useEffect, useId, type KeyboardEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { progressFillStyle } from "@/lib/progress-fill";
import { WalletTopupPanel } from "@/components/layout/workspace-wallet-topup";
import { WalletHistoryRow } from "@/components/layout/workspace-wallet-history-row";
import { WalletMembershipPanel } from "@/components/layout/workspace-wallet-membership";
import { MembershipSchedule, membershipQueryKey, refreshMembershipAccess } from "@/components/payment/membership";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { useCheckoutChannels } from "@/components/payment/purchase-method-picker";
import { PaymentOrdersPanel, paymentOrdersQueryKey } from "@/components/payment/payment-orders-panel";
import { AppModal } from "@/components/ui/product/app-modal";
import { formatCredits } from "@/constant/credits";
import { useAccountFileStorageUsage } from "@/hooks/use-account-file-storage-usage";
import { useWalletBalance } from "@/hooks/use-wallet-balance";
import { accountFileStorageUsageQueryKey, accountStorageMeter } from "@/lib/account-storage-usage";
import { estimatePaymentCharge, type PaymentOption } from "@/lib/payment-options";
import { getMembership, getMembershipCardStatus } from "@/services/api/membership";
import { listTopupProducts, type PaymentOrder, type TopupProduct } from "@/services/api/payments";
import { listMyStorageGrants } from "@/services/api/storage-grants";
import { getWallet, resolveGeneralCreditSources, redeemCredits, type WalletHistoryType, type WalletSummary } from "@/services/api/wallet";

import type { WorkspaceWalletOpenDetail } from "@/lib/workspace-wallet";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";

type WalletModalTab = NonNullable<WorkspaceWalletOpenDetail["tab"]>;
const shopSections = ["membership", "unlimited", "topup"] as const;

function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const current = tabs.findIndex((item) => item.getAttribute("aria-selected") === "true");
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + step + tabs.length) % tabs.length;
    tabs[next].focus();
    if (current !== next) tabs[next].click();
}

const storageGrantsQueryKey = ["account-storage-grants"] as const;
const emptyProducts: TopupProduct[] = [];

export function WorkspaceWalletModal({
    open,
    onClose,
    creditsEnabled = true,
    initialTab,
    pendingPaymentOrderId,
    paymentInvalid,
    preview,
}: {
    open: boolean;
    onClose: () => void;
    creditsEnabled?: boolean;
    initialTab?: WalletModalTab;
    pendingPaymentOrderId?: string;
    paymentInvalid?: boolean;
    preview?: { membership: ReactNode; creditProducts: TopupProduct[]; creditsPerYuan: number };
}) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const userId = useUserStore((state) => state.user?.id);
    const redeemPurchaseUrl = useAppearanceStore((state) => state.appearance.redeemPurchaseUrl);
    const [tab, setTab] = useState<WalletModalTab>(initialTab ?? "membership");
    const panelId = useId();
    const creditDetailsId = useId();
    const [creditDetailsOpen, setCreditDetailsOpen] = useState(false);
    const [walletResult, setWalletResult] = useState<{ type: WalletHistoryType; data: WalletSummary } | null>(null);
    const [walletLoading, setWalletLoading] = useState(false);
    const [walletError, setWalletError] = useState("");
    const [page, setPage] = useState(1);
    const [selectedProductId, setSelectedProductId] = useState("");
    const [selectedOptionKey, setSelectedOptionKey] = useState("");
    const [code, setCode] = useState("");
    const [redeeming, setRedeeming] = useState(false);
    const requestSequence = useRef(0);
    const historyAbort = useRef<AbortController | null>(null);
    const activeTab: WalletModalTab = creditsEnabled || tab === "orders" ? tab : "storage";
    const realView = open && !preview;
    const storageView = realView && activeTab === "storage";
    const balance = useWalletBalance(userId, realView && creditsEnabled);
    const storageQuery = useAccountFileStorageUsage(realView);
    const grantsQuery = useQuery({ queryKey: storageGrantsQueryKey, queryFn: listMyStorageGrants, enabled: storageView });
    const storageMeter = accountStorageMeter(storageQuery.data);

    const membershipView = realView && activeTab === "membership";
    const subscription = useQuery({ queryKey: ["membership", userId], queryFn: ({ signal }) => getMembership(signal), enabled: membershipView });
    const membershipSales = membershipView && subscription.data?.membershipCardsEnabled === true;
    const productsView = realView && (activeTab === "topup" || activeTab === "storage" || membershipSales);
    const productQueryKey = ["wallet-shop-products", userId] as const;
    const productQuery = useQuery({ queryKey: productQueryKey, queryFn: ({ signal }) => listTopupProducts(signal), enabled: productsView });
    const productKind = activeTab === "storage" ? "storage" : activeTab === "membership" ? "membership" : "credits";
    const catalog = preview?.creditProducts ?? productQuery.data?.products ?? emptyProducts;
    const categoryProducts = useMemo(() => catalog.filter((item) => item.enabled && item.kind === productKind), [catalog, productKind]);
    const membershipEnd = useUserStore((state) => state.userGroup?.membershipEndsAt);
    const membership = useQuery({
        queryKey: [...membershipQueryKey, userId],
        queryFn: ({ signal }) => getMembershipCardStatus(signal),
        enabled: membershipView && Boolean(userId && (membershipEnd || categoryProducts.length)),
    });
    const selectedProduct = categoryProducts.find((item) => item.id === selectedProductId) ?? categoryProducts.find((item) => item.canPurchase);
    const checkoutEnabled = productsView && ((!productQuery.data && !membershipView) || categoryProducts.some((item) => item.canPurchase));
    const { query: checkout, options: paymentOptions, rates, usdCnyRate } = useCheckoutChannels(checkoutEnabled, selectedProduct?.currency);
    const selectedOption = useMemo(() => paymentOptions.find((item) => item.key === selectedOptionKey), [paymentOptions, selectedOptionKey]);
    const historyType = activeTab === "income" ? "income" : "expenses";
    const wallet = walletResult?.data;
    const historyWallet = walletResult?.type === historyType ? wallet : undefined;

    const reloadWallet = async (targetPage = page, targetType: WalletHistoryType = historyType) => {
        if (!creditsEnabled || preview) return;
        const sequence = ++requestSequence.current;
        historyAbort.current?.abort();
        const controller = new AbortController();
        historyAbort.current = controller;
        setWalletLoading(true);
        setWalletError("");
        try {
            const result = await getWallet(targetPage, 20, targetType, controller.signal);
            if (sequence === requestSequence.current) setWalletResult({ type: targetType, data: result });
        } catch (error) {
            if (sequence === requestSequence.current) setWalletError(error instanceof Error ? error.message : t("account.wallet.loadFailed"));
        } finally {
            if (sequence === requestSequence.current) setWalletLoading(false);
        }
    };

    const openHistory = (nextTab: "income" | "history") => {
        setTab(nextTab);
        setPage(1);
        void reloadWallet(1, nextTab === "income" ? "income" : "expenses");
    };

    useEffect(() => {
        setTab(initialTab ?? "membership");
        setCreditDetailsOpen(false);
        setPage(1);
        if (!open) return;
        if (initialTab === "income" || initialTab === "history") void reloadWallet(1, initialTab === "income" ? "income" : "expenses");
        return () => {
            requestSequence.current += 1;
            historyAbort.current?.abort();
        };
    }, [open, initialTab, userId]);

    useEffect(() => {
        if (!open || !paymentInvalid) return;
        message.error(t("account.wallet.paymentInvalid"));
    }, [open, paymentInvalid]);

    const announceWalletUpdated = async () => {
        setPage(1);
        window.dispatchEvent(new CustomEvent("wallet:updated"));
        if (activeTab === "income" || activeTab === "history") await reloadWallet(1);
    };

    const announceGranted = async (order: PaymentOrder) => {
        void queryClient.invalidateQueries({ queryKey: productQueryKey });
        if (order.productKind === "storage") {
            await Promise.all([queryClient.invalidateQueries({ queryKey: accountFileStorageUsageQueryKey }), queryClient.invalidateQueries({ queryKey: storageGrantsQueryKey })]);
            return;
        }
        if (order.productKind === "membership" && order.membershipDays) {
            await Promise.all([announceWalletUpdated(), refreshMembershipAccess(), membership.refetch({ throwOnError: true }), queryClient.invalidateQueries({ queryKey: ["drama-models"] })]);
            return;
        }
        await announceWalletUpdated();
    };

    const payment = usePaymentOrderFlow({ onGranted: announceGranted });

    useEffect(() => {
        if (payment.order) void queryClient.invalidateQueries({ queryKey: paymentOrdersQueryKey });
    }, [payment.order, queryClient]);

    useEffect(() => {
        payment.resetIdempotency();
    }, [selectedProduct?.id, selectedOptionKey]);

    // 换了套餐后，当前支付入口可能因币种无法换算而不可用，改选第一个可用入口。
    useEffect(() => {
        if (!selectedProduct || !paymentOptions.length) return;
        const payable = (option: PaymentOption) => Boolean(estimatePaymentCharge(selectedProduct.amountFen, selectedProduct.currency, option.settlementCurrency, usdCnyRate));
        if (selectedOption && payable(selectedOption)) return;
        const next = paymentOptions.find(payable);
        if (next) setSelectedOptionKey(next.key);
    }, [selectedProduct, paymentOptions, selectedOption, usdCnyRate]);

    useEffect(() => {
        if (!open || !pendingPaymentOrderId || preview) return;
        void payment.showOrder(pendingPaymentOrderId);
    }, [open, pendingPaymentOrderId]);

    const redeem = async () => {
        const normalized = code.trim().toLowerCase();
        if (normalized.length !== 32) {
            message.error(t("account.wallet.redeemCodeInvalid"));
            return;
        }
        setRedeeming(true);
        try {
            await redeemCredits(normalized);
            setCode("");
            await announceWalletUpdated();
            message.success(t("account.wallet.redeemSuccess"));
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("account.wallet.redeemFailed"));
        } finally {
            setRedeeming(false);
        }
    };

    const startPayment = async () => {
        if (preview || checkout.isPending || checkout.isError) return;
        if (!selectedProduct || !selectedOption) {
            message.error(t("account.wallet.selectRequired"));
            return;
        }
        if (!selectedProduct.canPurchase) {
            message.error(t("account.wallet.productUnavailable"));
            return;
        }
        if (!estimatePaymentCharge(selectedProduct.amountFen, selectedProduct.currency, selectedOption.settlementCurrency, usdCnyRate)) {
            message.error(t("creator.exchangeUnavailable", { from: selectedProduct.currency, to: selectedOption.settlementCurrency }));
            return;
        }
        await payment.start(selectedProduct.id, selectedOption.providerId, selectedOption.method, selectedProduct.kind === "membership" ? { membershipVersion: selectedProduct.updatedAt } : undefined);
    };

    const title = t(creditsEnabled ? "account.wallet.shop.title" : "account.wallet.titleStorage");
    const account = preview ? undefined : (balance.account ?? wallet?.account);
    const generalSources = resolveGeneralCreditSources(account);
    const available = account ? account.availableMicrocredits + (account.imageAvailableMicrocredits || 0) + (account.videoAvailableMicrocredits || 0) : 0;
    const reserved = account ? account.reservedMicrocredits + (account.imageReservedMicrocredits || 0) + (account.videoReservedMicrocredits || 0) : 0;
    const hasRestrictedCredits = Boolean(account && ((account.imageAvailableMicrocredits || 0) > 0 || (account.videoAvailableMicrocredits || 0) > 0));
    const hasRestrictedReserved = Boolean(account && ((account.imageReservedMicrocredits || 0) > 0 || (account.videoReservedMicrocredits || 0) > 0));
    const balanceError = walletError || balance.error?.message;
    const walletInitialLoading = (walletLoading || balance.refreshing) && !account && !balanceError;
    const walletInitialError = Boolean(balanceError) && !account;
    const walletStale = Boolean(balanceError) && Boolean(account);
    const totalPages = Math.max(1, Math.ceil((historyWallet?.total || 0) / 20));
    const centerName = creditsEnabled ? t("nav.tools.wallet") : t("account.wallet.topupCenter");

    const tabButton = (id: WalletModalTab, label: string) => (
        <button key={id} id={`${panelId}-${id}`} type="button" role="tab" aria-controls={panelId} aria-selected={activeTab === id} tabIndex={activeTab === id ? 0 : -1} onClick={() => (id === "income" || id === "history" ? openHistory(id) : setTab(id))}>
            {label}
        </button>
    );
    const showRedeem = () => {
        setTab("redeem");
        document.getElementById(`${panelId}-redeem`)?.focus();
    };
    const productsError =
        productQuery.isError && !preview ? (
            <div className="workspace-wallet-content wallet-shop-membership">
                <Alert type="error" title={t("account.wallet.configLoadFailed")} description={productQuery.error.message} action={<Button onClick={() => void productQuery.refetch()}>{t("common.retry")}</Button>} />
            </div>
        ) : null;

    const topupPanel = (
        <WalletTopupPanel
            loading={!preview && productQuery.isPending}
            kind={productKind}
            products={categoryProducts}
            paymentOptions={paymentOptions}
            usdCnyRate={usdCnyRate}
            rateLoading={rates.isFetching}
            previewDescription={preview && t("account.wallet.shop.previewTopup", { credits: preview.creditsPerYuan })}
            selectedProduct={selectedProduct}
            onSelectProduct={setSelectedProductId}
            selectedOptionKey={selectedOptionKey}
            onSelectOption={setSelectedOptionKey}
            creating={payment.creating}
            checkoutLoading={checkoutEnabled && checkout.isPending}
            checkoutError={checkoutEnabled && checkout.isError ? checkout.error.message : undefined}
            onRetryCheckout={() => void checkout.refetch()}
            onRedeem={creditsEnabled && activeTab === "topup" && !preview ? showRedeem : undefined}
            onPay={() => void startPayment()}
            storageUsage={storageQuery.isError ? undefined : storageQuery.data}
            storageGrants={grantsQuery.data?.grants || []}
            membership={membership.data}
            membershipError={membership.error?.message}
            onCleanAssets={() => {
                onClose();
                navigate("/assets");
            }}
        />
    );
    return (
        <>
            <AppModal
                flush
                open={open}
                title={<span className="sr-only">{title}</span>}
                footer={null}
                centered
                width="min(920px, calc(100vw - 28px))"
                onCancel={onClose}
                rootClassName="workspace-wallet-modal"
                classNames={{ header: "workspace-wallet-modal-label" }}
                getContainer={() => document.body}
            >
                <div className="workspace-wallet-shell" data-section={activeTab} data-preview={preview ? "" : undefined}>
                    <header className="workspace-wallet-header">
                        <div>
                            <h2>{title}</h2>
                            {preview ? <p>{t("account.wallet.shop.preview")}</p> : null}
                        </div>
                        <div className="workspace-wallet-stats">
                            {creditsEnabled && !preview ? (
                                <button
                                    type="button"
                                    className="workspace-wallet-balance"
                                    aria-expanded={account ? creditDetailsOpen : undefined}
                                    aria-controls={account ? creditDetailsId : undefined}
                                    disabled={!account}
                                    onClick={() => setCreditDetailsOpen((visible) => !visible)}
                                >
                                    <span className="workspace-wallet-balance-label">
                                        {t("shell.account.availableCredits")}
                                        {account ? <ChevronDown aria-hidden="true" /> : null}
                                    </span>
                                    <strong data-testid="wallet-balance-value">{account ? formatCredits(available, 6) : walletInitialLoading ? t("nav.sidebar.loading") : "--"}</strong>
                                    {account ? (
                                        <small data-testid="wallet-balance-reserved">
                                            {t("account.wallet.reserved", { amount: formatCredits(reserved, 6) })}
                                            {hasRestrictedReserved
                                                ? `（${[
                                                      `${t("account.wallet.sources.general")} ${formatCredits(account.reservedMicrocredits, 6)}`,
                                                      (account.imageReservedMicrocredits || 0) > 0 ? `${t("account.wallet.sources.imageOnly")} ${formatCredits(account.imageReservedMicrocredits || 0, 6)}` : null,
                                                      (account.videoReservedMicrocredits || 0) > 0 ? `${t("account.wallet.sources.videoOnly")} ${formatCredits(account.videoReservedMicrocredits || 0, 6)}` : null,
                                                  ]
                                                      .filter(Boolean)
                                                      .join(" · ")}）`
                                                : null}
                                        </small>
                                    ) : walletInitialLoading ? (
                                        <small data-testid="wallet-balance-loading">{t("account.layout.state.loading")}</small>
                                    ) : (
                                        <small>{t("account.wallet.reserved", { amount: "--" })}</small>
                                    )}
                                </button>
                            ) : null}
                            <button
                                type="button"
                                className="workspace-wallet-balance is-storage"
                                aria-pressed={activeTab === "storage"}
                                aria-label={storageQuery.isError ? t("account.layout.storage.retryLabel") : t("account.wallet.viewStorage")}
                                onClick={() => (storageQuery.isError ? void storageQuery.refetch() : setTab("storage"))}
                            >
                                <span className="workspace-wallet-balance-label">
                                    <HardDrive aria-hidden="true" /> {t("account.wallet.storage")}
                                    <ChevronRight aria-hidden="true" />
                                </span>
                                <strong>{preview ? null : storageQuery.isError ? t("account.layout.storage.retryTitle") : storageQuery.data ? `${storageMeter.usedLabel} / ${storageMeter.totalLabel}` : "--"}</strong>
                                {!preview && storageQuery.data && !storageQuery.isError ? (
                                    <small className="workspace-wallet-storage-meta">
                                        <span className="wallet-topup-storage-track" aria-hidden="true">
                                            <span style={progressFillStyle(storageMeter.percent)} />
                                        </span>
                                        {storageMeter.state === "read_only"
                                            ? t("account.wallet.storageReadOnly")
                                            : storageMeter.state === "grace"
                                              ? t("account.wallet.storageGrace")
                                              : storageMeter.purchasedLabel
                                                ? t("account.wallet.storagePurchased", { size: storageMeter.purchasedLabel })
                                                : t("account.layout.storage.remaining", { size: storageMeter.remainingLabel })}
                                    </small>
                                ) : null}
                            </button>
                        </div>
                        {creditsEnabled && (walletInitialError || walletStale) ? (
                            <p className="workspace-wallet-load-error" data-testid={walletStale ? "wallet-balance-stale" : "wallet-balance-error"} role={walletStale ? "status" : "alert"}>
                                {t("account.wallet.loadFailed")}
                                {walletStale ? ` · ${t("account.wallet.sources.stale")}` : ""} · {balanceError}
                            </p>
                        ) : null}
                        {creditsEnabled && account ? (
                            <div id={creditDetailsId} className="workspace-wallet-credit-details" hidden={!creditDetailsOpen}>
                                {hasRestrictedCredits ? (
                                    <p data-testid="wallet-balance-pools">
                                        {t("shell.account.availableCredits")} ·{" "}
                                        {[
                                            `${t("account.wallet.sources.general")} ${formatCredits(account.availableMicrocredits, 6)}`,
                                            (account.imageAvailableMicrocredits || 0) > 0 ? `${t("account.wallet.sources.imageOnly")} ${formatCredits(account.imageAvailableMicrocredits || 0, 6)}` : null,
                                            (account.videoAvailableMicrocredits || 0) > 0 ? `${t("account.wallet.sources.videoOnly")} ${formatCredits(account.videoAvailableMicrocredits || 0, 6)}` : null,
                                        ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </p>
                                ) : null}
                                <div data-testid="wallet-credit-source-breakdown">
                                    {generalSources.status === "ready" ? (
                                        <>
                                            <p>
                                                {t("account.wallet.sources.summary")}
                                                {hasRestrictedReserved ? ` · ${t("account.wallet.sources.reservedNote")}` : ""}
                                            </p>
                                            <ul>
                                                {[
                                                    { label: t("account.wallet.sources.gift"), amount: generalSources.giftAvailableMicrocredits, frozen: generalSources.giftReservedMicrocredits },
                                                    { label: t("account.wallet.sources.topup"), amount: generalSources.topupAvailableMicrocredits, frozen: generalSources.topupReservedMicrocredits },
                                                    { label: t("account.wallet.sources.legacy"), amount: generalSources.legacyAvailableMicrocredits, frozen: generalSources.legacyReservedMicrocredits },
                                                ].map(({ label, amount, frozen }) => (
                                                    <li key={label}>
                                                        {label} <b>{formatCredits(amount, 6)}</b>
                                                        {frozen > 0 ? ` (${t("account.wallet.reserved", { amount: formatCredits(frozen, 6) })})` : ""}
                                                    </li>
                                                ))}
                                            </ul>
                                        </>
                                    ) : generalSources.reason === "mismatch" ? (
                                        t("account.wallet.sources.mismatch")
                                    ) : (
                                        t("account.wallet.sources.unavailable")
                                    )}
                                </div>
                            </div>
                        ) : null}
                    </header>

                    <div className="workspace-wallet-navigation" role="tablist" aria-label={centerName} onKeyDown={navigateTabs}>
                        {creditsEnabled && (
                            <div className="workspace-wallet-tabs" role="presentation">
                                {shopSections.map((section) => tabButton(section, t(`account.wallet.shop.${section}`)))}
                            </div>
                        )}
                        <div className="workspace-wallet-actions" role="presentation">
                            {tabButton("storage", t("account.wallet.storage"))}
                            {tabButton("orders", t("account.payment.ordersTitle"))}
                            {creditsEnabled && (
                                <>
                                    {tabButton("redeem", t("account.wallet.tabRedeem"))}
                                    {tabButton("income", t("account.wallet.tabIncome"))}
                                    {tabButton("history", t("account.wallet.tabHistory"))}
                                </>
                            )}
                        </div>
                    </div>
                    <div className="workspace-wallet-panel" role="tabpanel" id={panelId} aria-labelledby={`${panelId}-${activeTab}`}>
                        {activeTab === "membership" ? (
                            (preview?.membership ?? (
                                <>
                                    <WalletMembershipPanel
                                        membership={subscription}
                                        onManage={() => {
                                            onClose();
                                            navigate("/membership");
                                        }}
                                    />
                                    {membershipSales && productsError ? (
                                        productsError
                                    ) : membershipSales && (categoryProducts.length > 0 || productQuery.isPending) ? (
                                        topupPanel
                                    ) : membership.data?.periods.length ? (
                                        <MembershipSchedule state={membership.data} />
                                    ) : null}
                                </>
                            ))
                        ) : activeTab === "unlimited" ? (
                            <div className="workspace-wallet-content">
                                <div className="workspace-wallet-shop-empty">
                                    <Infinity size={27} aria-hidden />
                                    <p>{t("account.wallet.shop.noUnlimited")}</p>
                                </div>
                            </div>
                        ) : activeTab === "topup" || activeTab === "storage" ? (
                            (productsError ?? topupPanel)
                        ) : preview ? (
                            <div className="workspace-wallet-content">
                                <div className="workspace-wallet-shop-empty">
                                    <p>{t("account.wallet.shop.previewAccount")}</p>
                                </div>
                            </div>
                        ) : activeTab === "orders" ? (
                            <PaymentOrdersPanel onOpen={(id) => void payment.showOrder(id)} />
                        ) : activeTab === "redeem" ? (
                            <div className="workspace-wallet-content is-redeem">
                                <section className="workspace-wallet-section is-redeem">
                                    <div className="workspace-wallet-section-heading">
                                        <div>
                                            <h3>{t("account.wallet.redeemTitle")}</h3>
                                            <p>
                                                {t("account.wallet.redeemDescription")}
                                                {redeemPurchaseUrl ? (
                                                    <a className="workspace-wallet-redeem-link" href={redeemPurchaseUrl} target="_blank" rel="noopener noreferrer">
                                                        {t("account.wallet.redeemGet")}
                                                    </a>
                                                ) : null}
                                            </p>
                                        </div>
                                        <div className="workspace-wallet-redeem-row">
                                            <Input size="large" value={code} maxLength={32} placeholder={t("account.wallet.redeemPlaceholder")} onChange={(event) => setCode(event.target.value.replace(/\s/g, ""))} onPressEnter={() => void redeem()} />
                                            <Button size="large" loading={redeeming} disabled={code.trim().length !== 32} onClick={() => void redeem()}>
                                                {t("account.wallet.redeemSubmit")}
                                            </Button>
                                        </div>
                                    </div>
                                </section>
                            </div>
                        ) : (
                            <div className="workspace-wallet-content is-history">
                                <div className="workspace-wallet-history-toolbar">
                                    <div>
                                        <h3>{t(activeTab === "income" ? "account.wallet.tabIncome" : "account.wallet.tabHistory")}</h3>
                                        <p>{t(activeTab === "income" ? "account.wallet.incomeDescription" : "account.wallet.historyDescription")}</p>
                                    </div>
                                    <Button type="text" icon={<RefreshCw />} loading={walletLoading} onClick={() => void reloadWallet(page)}>
                                        {t("common.refresh")}
                                    </Button>
                                </div>
                                <div className="workspace-wallet-history-scroll">
                                    {walletError ? (
                                        <div className="workspace-wallet-inline-state is-error">
                                            <CircleAlert />
                                            <div>
                                                <strong>{t("account.wallet.historyLoadFailed")}</strong>
                                                <span>{walletError}</span>
                                            </div>
                                            <Button onClick={() => void reloadWallet(page)}>{t("common.retry")}</Button>
                                        </div>
                                    ) : walletLoading && !historyWallet ? (
                                        <Skeleton active paragraph={{ rows: 6 }} />
                                    ) : historyWallet?.entries.length ? (
                                        <div className="workspace-wallet-ledger">
                                            {historyWallet.entries.map((entry) => (
                                                <WalletHistoryRow key={`${entry.type}:${entry.id}`} entry={entry} />
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="workspace-wallet-empty">
                                            <History />
                                            <strong>{t(activeTab === "income" ? "account.wallet.incomeEmpty" : "account.wallet.historyEmpty")}</strong>
                                            <span>{t(activeTab === "income" ? "account.wallet.incomeEmptyHint" : "account.wallet.historyEmptyHint")}</span>
                                        </div>
                                    )}
                                </div>
                                <div className="workspace-wallet-pagination">
                                    <span>{t("account.wallet.pageOf", { page, total: totalPages })}</span>
                                    <button
                                        type="button"
                                        disabled={page <= 1 || walletLoading}
                                        aria-label={t("account.layout.pagination.prev")}
                                        onClick={() => {
                                            const next = page - 1;
                                            setPage(next);
                                            void reloadWallet(next);
                                        }}
                                    >
                                        <ChevronLeft />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={page >= totalPages || walletLoading}
                                        aria-label={t("account.layout.pagination.next")}
                                        onClick={() => {
                                            const next = page + 1;
                                            setPage(next);
                                            void reloadWallet(next);
                                        }}
                                    >
                                        <ChevronRight />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </AppModal>

            {payment.dialog}
        </>
    );
}
