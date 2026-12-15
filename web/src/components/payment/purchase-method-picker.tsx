import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Select } from "antd";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { estimatePaymentCharge, paymentOptionsFromProviders } from "@/lib/payment-options";
import { formatPaymentAmount, getPaymentSettings, listPaymentProviders } from "@/services/api/payments";
import { isStalledRead } from "@/services/api/request";
import { useUserStore } from "@/stores/use-user-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

export function useCheckoutChannels(enabled: boolean, currency = "CNY", planRate?: string) {
    const userId = useUserStore((s) => s.user?.id);
    const { t } = useInterfaceTranslation();
    const query = useQuery({
        queryKey: ["purchase-methods", userId],
        queryFn: ({ signal }) => listPaymentProviders(signal),
        enabled: Boolean(userId && enabled),
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
    });
    const options = useMemo(() => {
        const providers = (query.data?.providers ?? []).filter((provider) => provider.enabled && provider.pluginEnabled && provider.configured);
        return paymentOptionsFromProviders(providers).map((option) => {
            if (option.name === option.method && (option.method === "alipay" || option.method === "wxpay")) {
                return { ...option, name: t(option.method === "alipay" ? "storageUi.alipay" : "storageUi.wechatPay") };
            }
            return option;
        });
    }, [query.data, t]);
    const rates = useQuery({
        queryKey: ["purchase-exchange-rate", userId],
        queryFn: ({ signal }) => getPaymentSettings(signal),
        enabled: Boolean(userId && enabled && planRate === undefined && options.some((option) => option.settlementCurrency !== currency)),
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
        retry: false,
    });
    // The public plan catalog and payment settings read the same server rate.
    return { query, options, rates, usdCnyRate: planRate ?? (rates.isError ? "" : (rates.data?.settings.usdCnyRate ?? "")) };
}

export function usePurchaseMethod(enabled: boolean, currency = "CNY", planRate?: string) {
    const { t } = useTranslation();
    const { query, options, rates, usdCnyRate } = useCheckoutChannels(enabled, currency, planRate);
    const [selected, setSelected] = useState("");
    const method = options.find((item) => item.key === selected) ?? options.find((item) => item.settlementCurrency === currency) ?? options[0];
    const waitingForRate = planRate === undefined && method?.settlementCurrency !== currency && rates.fetchStatus !== "idle";
    const quote = (amount: number) => (!query.isError && !waitingForRate && method ? estimatePaymentCharge(amount, currency, method.settlementCurrency, usdCnyRate) : null);
    const quoteHint = (amount: number) => {
        if (query.isError || !method || method.settlementCurrency === currency || waitingForRate) return null;
        const charge = quote(amount);
        return charge ? t("account.wallet.topup.convertedAmount", { amount: formatPaymentAmount(charge.amountFen, charge.currency) }) : t("creator.exchangeUnavailable", { from: currency, to: method.settlementCurrency });
    };
    const picker = query.isError ? (
        <Alert type="error" title={query.error.message} action={<Button onClick={() => void query.refetch()}>{t("common.retry")}</Button>} />
    ) : (
        <div className="flex flex-wrap items-center gap-2">
            <Select
                aria-label={t("creator.method")}
                className="min-w-40"
                loading={query.isFetching || waitingForRate}
                placeholder={t(query.isSuccess && !options.length ? "creator.noMethod" : "creator.method")}
                value={method?.key}
                options={options.map((option) => ({ value: option.key, label: option.name }))}
                onChange={setSelected}
            />
            {planRate === undefined && method && method.settlementCurrency !== currency && rates.isError && (
                <Button size="small" onClick={() => void rates.refetch()}>
                    {t("common.retry")}
                </Button>
            )}
        </div>
    );
    return { method, methods: query.isError ? [] : options, picker, quote, quoteHint, channels: query };
}
