import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Spin } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { formatCredits } from "@/constant/credits";
import { formatPaymentAmount, listPublicCreditPacks, listTopupProducts, type CreditPack } from "@/services/api/payments";
import { useUserStore } from "@/stores/use-user-store";

export default function CreditShop() {
    const { t } = useTranslation();
    const userId = useUserStore((state) => state.user?.id);
    const client = useQueryClient();
    const location = useLocation();
    const navigate = useNavigate();
    const catalog = useQuery({
        queryKey: ["credit-shop-products", userId || null],
        queryFn: async ({ signal }): Promise<CreditPack[]> => (userId ? (await listTopupProducts(signal)).products.filter((product) => product.kind === "credits") : (await listPublicCreditPacks(signal)).products),
    });
    const [selection, setSelection] = useState("");
    const products = catalog.data ?? [];
    const selected = products.find((product) => product.id === selection) ?? products.find((product) => product.canPurchase);
    const { method, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId && selected), selected?.currency);
    const payment = usePaymentOrderFlow({
        onGranted: async () => {
            await Promise.all([client.invalidateQueries({ queryKey: ["wallet"] }), client.invalidateQueries({ queryKey: ["credit-shop-products", userId] })]);
        },
    });
    const buy = () => {
        if (!selected?.canPurchase) return;
        if (!userId) {
            navigate("/login?next=" + encodeURIComponent(location.pathname + location.search));
            return;
        }
        if (method && quote(selected.amountFen)) {
            void payment.start(selected.id, method.providerId, method.method, { expectedAmountFen: selected.amountFen });
        }
    };
    if (catalog.isPending) return <Spin />;
    if (catalog.isError) return <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />;
    if (!products.length) return <EmptyState description={t("creator.noCreditPacks")} />;
    return (
        <>
            <div role="group" aria-label={t("creator.creditShop")} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((product) => (
                    <button
                        key={product.id}
                        type="button"
                        className="space-y-2 rounded-xl border border-border bg-surface p-5 text-start aria-pressed:border-primary disabled:opacity-60"
                        aria-pressed={selected?.id === product.id}
                        disabled={!product.canPurchase}
                        onClick={() => setSelection(product.id)}
                    >
                        <span className="block font-semibold">{product.name}</span>
                        <strong className="block text-2xl">{t("account.wallet.topup.creditsValue", { amount: formatCredits(product.creditsMicrocredits) })}</strong>
                        <span className="block">{formatPaymentAmount(product.amountFen, product.currency)}</span>
                        {!product.canPurchase && <span className="block text-sm">{t("creator.saleUnavailable")}</span>}
                    </button>
                ))}
            </div>
            {selected && (
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface p-4">
                    <strong>
                        {selected.name} · {formatPaymentAmount(selected.amountFen, selected.currency)}
                    </strong>
                    {userId && picker}
                    {quoteHint(selected.amountFen)}
                    <Button type="primary" loading={payment.creating} disabled={!selected.canPurchase || Boolean(userId && !quote(selected.amountFen))} onClick={buy}>
                        {t(userId ? "creator.buy" : "creator.login")}
                    </Button>
                </div>
            )}
            {payment.dialog}
        </>
    );
}
