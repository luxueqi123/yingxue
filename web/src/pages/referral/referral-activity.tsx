import { App, Button, Input, Skeleton } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PaginationBar } from "@/components/layout/workspace-page";
import { referralRewardLabel } from "@/lib/referral-reward-labels";
import { listReferralRewards, revokeReferralReward, type ReferralRewardPolicy } from "@/services/api/referral";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { useUserStore } from "@/stores/use-user-store";

export function ReferralActivity({ policy, admin = false }: { policy?: ReferralRewardPolicy | null; admin?: boolean }) {
    const { locale, t } = useInterfaceTranslation();
    const userId = useUserStore((state) => state.user?.id);
    const [page, setPage] = useState(1);
    const [editing, setEditing] = useState("");
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const { message } = App.useApp();
    const cache = useQueryClient();
    const query = useQuery({ queryKey: ["referral-activity", userId, admin, page], queryFn: () => listReferralRewards(page, admin), enabled: Boolean(userId) });
    const word = (key: Parameters<typeof referralRewardLabel>[1]) => referralRewardLabel(locale, key);
    const fmt = (v: number) => v.toLocaleString(locale);
    const percent = (v: number) => (v / 10000).toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
    const revoke = async () => {
        setBusy(true);
        try {
            await revokeReferralReward(editing, reason.trim());
            await cache.invalidateQueries({ queryKey: ["referral-activity"] });
            setEditing("");
            setReason("");
        } catch (err) {
            message.error(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };
    if (!policy && !query.error && !query.data?.total) return null;
    return (
        <section className="referral-page-link-card">
            <h2>{word("activity")}</h2>
            {policy && (
                <dl className="flex flex-wrap gap-x-5 gap-y-2">
                    {policy.registrationCredits > 0 && (
                        <div>
                            <dt>{word("registration")}</dt>
                            <dd>
                                {fmt(policy.registrationCredits)} {t("credits")}
                            </dd>
                        </div>
                    )}
                    {policy.welcomeCredits > 0 && (
                        <div>
                            <dt>{word("welcome")}</dt>
                            <dd>
                                {fmt(policy.welcomeCredits)} {t("credits")}
                            </dd>
                        </div>
                    )}
                    {policy.firstOrderRateBasisPoints > 0 && (
                        <div>
                            <dt>{word("first_order")}</dt>
                            <dd>
                                {percent(policy.firstOrderRateBasisPoints)} · {word("cap")} {fmt(policy.firstOrderCapCredits)} {t("credits")}
                            </dd>
                        </div>
                    )}
                    {policy.tiers?.map((tier) => (
                        <div key={tier.paidFriends}>
                            <dt>
                                {word("paid")} ≥ {fmt(tier.paidFriends)}
                            </dt>
                            <dd>{t("followupUi.commissionRate", { rate: percent(tier.rateBasisPoints) })}</dd>
                        </div>
                    ))}
                    {policy.holdDays > 0 && (
                        <div>
                            <dt>{word("hold")}</dt>
                            <dd>{fmt(policy.holdDays)}</dd>
                        </div>
                    )}
                </dl>
            )}
            {query.isPending ? (
                <Skeleton active paragraph={{ rows: 1 }} />
            ) : query.error ? (
                <p role="alert">{query.error.message}</p>
            ) : (
                query.data?.rewards.map((record) => (
                    <div key={record.id} className="referral-page-record-row">
                        <div>
                            {word(record.kind)} · {word(record.status)}
                            <small>
                                {new Date(record.status === "locked" ? record.availableAt : record.createdAt).toLocaleString(locale)}
                                {admin && ` · ${record.userId}`}
                            </small>
                            {record.revokeReason && <small>{record.revokeReason}</small>}
                            {record.recoveredMicrocredits > 0 && (
                                <small>
                                    {word("recovered")} {fmt(record.recoveredMicrocredits / 1_000_000)} {t("credits")}
                                </small>
                            )}
                        </div>
                        <b>
                            {fmt(record.amountMicrocredits / 1_000_000)} {t("credits")}
                        </b>
                        {admin &&
                            (record.status === "locked" || record.status === "granted") &&
                            (editing === record.id ? (
                                <span className="flex flex-wrap items-center gap-1">
                                    <Input aria-label="撤销原因" placeholder="撤销原因" maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} />
                                    <Button danger loading={busy} disabled={!reason.trim()} onClick={() => void revoke()}>
                                        确认撤销
                                    </Button>
                                    <Button onClick={() => setEditing("")}>{t("common.cancel")}</Button>
                                </span>
                            ) : (
                                <Button
                                    danger
                                    onClick={() => {
                                        setEditing(record.id);
                                        setReason("");
                                    }}
                                >
                                    撤销
                                </Button>
                            ))}
                    </div>
                ))
            )}
            {(query.data?.total ?? 0) > 20 && <PaginationBar current={page} pageSize={20} pageSizeOptions={[20]} total={query.data!.total} onChange={setPage} />}
        </section>
    );
}
