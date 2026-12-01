import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Select } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { listPaymentProviders } from "@/services/api/payments";
import { useUserStore } from "@/stores/use-user-store";

export function usePurchaseMethod(enabled: boolean) {
    const { t } = useTranslation();
    const userId = useUserStore((s) => s.user?.id);
    const query = useQuery({ queryKey: ["purchase-methods", userId], queryFn: ({ signal }) => listPaymentProviders(signal), enabled: Boolean(userId && enabled) });
    const [selected, setSelected] = useState("");
    const options = (query.data?.providers ?? [])
        .filter((p) => p.enabled && p.configured && p.pluginEnabled)
        .flatMap<{ value: string; label: string; provider: string; method?: string }>((p) =>
            p.methods?.length ? p.methods.map((m) => ({ value: `${p.id}:${m.id}`, label: m.name, provider: p.id, method: m.id })) : [{ value: p.id, label: p.name, provider: p.id }],
        );
    const method = options.find((item) => item.value === selected) ?? options[0];
    const picker = query.isError ? (
        <Alert type="error" title={query.error.message} action={<Button onClick={() => void query.refetch()}>{t("common.retry")}</Button>} />
    ) : (
        <Select aria-label={t("creator.method")} className="min-w-40" loading={query.isFetching} placeholder={t(query.isSuccess && !options.length ? "creator.noMethod" : "creator.method")} value={method?.value} options={options} onChange={setSelected} />
    );
    return { method, picker };
}
