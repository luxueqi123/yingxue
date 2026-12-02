import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Spin } from "antd";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/product/app-modal";
import { createClientUUID } from "@/lib/client-id";
import { cancelMembershipRenewal, createMembershipRenewal, quoteMembershipRenewal, syncMembershipRenewal, type MembershipRenewal } from "@/services/api/membership";
import { formatPaymentAmount } from "@/services/api/payments";

export function ExistingRenewal({ renewal, userId }: { renewal: MembershipRenewal; userId: string }) {
    const { t, i18n } = useTranslation();
    const client = useQueryClient();
    const [confirmCancel, setConfirmCancel] = useState(false);
    const change = useMutation({
        mutationFn: (action: "cancel" | "refresh") => (action === "cancel" ? cancelMembershipRenewal(renewal.id) : syncMembershipRenewal(renewal.id)),
        onSuccess: async () => {
            setConfirmCancel(false);
            await client.invalidateQueries({ queryKey: ["membership", userId] });
        },
    });
    const terminal = ["CANCELLED", "EXPIRED"].includes(renewal.status);
    return (
        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <h2 className="font-semibold">
                {t("creator.automaticRenewal")} · {renewal.planName}
            </h2>
            <p>
                {t("creator.renewEvery", { amount: formatPaymentAmount(renewal.settlementAmountMinor, renewal.settlementCurrency), months: renewal.months })} · {t("creator.renewStatus" + renewal.status, { defaultValue: renewal.status })}
            </p>
            {renewal.nextBillingAt && (
                <p>
                    {t("creator.nextPayment")} {new Date(renewal.nextBillingAt).toLocaleDateString(i18n.language)}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                {renewal.status === "APPROVAL_PENDING" && renewal.approvalUrl && <Button href={renewal.approvalUrl}>{t("creator.approvePayPal")}</Button>}
                <Button loading={change.isPending} onClick={() => change.mutate("refresh")}>
                    {t("common.refresh")}
                </Button>
                {!terminal && (
                    <Button disabled={change.isPending} onClick={() => setConfirmCancel(true)}>
                        {t("creator.cancelRenewal")}
                    </Button>
                )}
            </div>
            {change.isError && <Alert type="error" title={change.error.message} />}
            <AppModal
                open={confirmCancel}
                title={t("creator.cancelRenewal")}
                onCancel={() => setConfirmCancel(false)}
                footer={
                    <Button danger loading={change.isPending} onClick={() => change.mutate("cancel")}>
                        {t("creator.confirmCancelRenewal")}
                    </Button>
                }
            >
                <p>{t("creator.cancelRenewalNote")}</p>
            </AppModal>
        </section>
    );
}

export function RenewalOffer({ productId, name, price, months, userId, onClose }: { productId: string; name: string; price: number; months: number; userId: string; onClose: () => void }) {
    const { t } = useTranslation();
    const client = useQueryClient();
    const [accepted, setAccepted] = useState(false);
    const key = useRef("");
    const quote = useQuery({ queryKey: ["membership-renewal-quote", userId, productId], queryFn: ({ signal }) => quoteMembershipRenewal(productId, signal), staleTime: 0, refetchOnMount: "always" });
    const current = !quote.isError && !quote.isFetching && quote.data?.amountFen === price && quote.data.months === months ? quote.data : undefined;
    const start = useMutation({
        mutationFn: () => {
            if (!accepted || !current) throw new Error(t("creator.reviewRenewal"));
            key.current ||= createClientUUID();
            return createMembershipRenewal(productId, current, key.current);
        },
        onSuccess: async ({ renewal }) => {
            await client.invalidateQueries({ queryKey: ["membership", userId] });
            if (renewal.approvalUrl) window.location.assign(renewal.approvalUrl);
            else onClose();
        },
    });
    return (
        <AppModal
            open
            title={name + " · " + t("creator.automaticRenewal")}
            onCancel={onClose}
            footer={
                <Button type="primary" disabled={!accepted || !current} loading={start.isPending} onClick={() => start.mutate()}>
                    {t("creator.approvePayPal")}
                </Button>
            }
        >
            {quote.isFetching ? (
                <Spin />
            ) : current ? (
                <div className="space-y-3">
                    <p className="font-semibold">{t("creator.renewEvery", { amount: formatPaymentAmount(current.settlementAmountMinor, current.settlementCurrency), months })}</p>
                    <Checkbox checked={accepted} onChange={(e) => setAccepted(e.target.checked)}>
                        {t("creator.acceptRenewal")}
                    </Checkbox>
                </div>
            ) : (
                <Alert type="error" title={quote.error?.message || t("creator.reviewRenewal")} action={<Button onClick={() => void quote.refetch()}>{t("common.retry")}</Button>} />
            )}
            {start.isError && <Alert type="error" title={start.error.message} />}
        </AppModal>
    );
}
