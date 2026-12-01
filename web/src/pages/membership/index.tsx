import { Alert, Button, InputNumber, Select, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { formatCredits } from "@/constant/credits";
import { formatStorageCapacity } from "@/lib/account-storage-usage";
import { getMembership, getPublicPlans, type MembershipPlan } from "@/services/api/membership";
import { formatPaymentAmount } from "@/services/api/payments";
import { getTeamSeats, listTeams } from "@/services/api/teams";
import { useUserStore } from "@/stores/use-user-store";

const periods = [
    { months: 1, label: "creator.month" },
    { months: 3, label: "creator.quarter" },
    { months: 12, label: "creator.year" },
];

function offer(plan: MembershipPlan, months: number) {
    if (months === 3) return { price: plan.quarterlyAmountFen, id: plan.quarterlyProductId };
    if (months === 12) return { price: plan.annualAmountFen, id: plan.annualProductId };
    return { price: plan.monthlyAmountFen, id: plan.monthlyProductId };
}

export default function MembershipPage() {
    const { t, i18n } = useTranslation();
    const date = (s: string) => new Date(s).toLocaleDateString(i18n.language);
    const userId = useUserStore((s) => s.user?.id);
    const teamsEnabled = useUserStore((s) => s.features.teamsEnabled);
    const navigate = useNavigate();
    const client = useQueryClient();
    const [params, setParams] = useSearchParams();
    const teamMode = params.get("audience") === "team" || Boolean(params.get("teamId"));
    const period = Number(params.get("months")) || 1;
    const months = periods.some((p) => p.months === period) ? period : 1;
    const setParam = (changes: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
        }
        setParams(next, { replace: true });
    };
    const member = useQuery({ queryKey: ["membership", userId], queryFn: ({ signal }) => getMembership(signal), enabled: Boolean(userId) });
    const catalog = useQuery({ queryKey: ["public-membership-plans"], queryFn: ({ signal }) => getPublicPlans(signal), enabled: !userId });
    const teams = useQuery({ queryKey: ["purchase-companies", userId], queryFn: ({ signal }) => listTeams(signal), enabled: Boolean(teamMode && userId && teamsEnabled) });
    const companies = (teams.data ?? []).filter((t) => !t.parentId && t.role === "owner");
    const company = companies.find((t) => t.id === params.get("teamId")) ?? companies[0];
    const seats = useQuery({ queryKey: ["team-seats", userId, company?.id], queryFn: ({ signal }) => getTeamSeats(company!.id, signal), enabled: Boolean(company && teamMode) });
    const [quantity, setQuantity] = useState<number | null>(null);
    const [renewId, setRenewId] = useState("");
    const selectedGrant = seats.data?.grants.find((g) => g.orderId === renewId);
    const min = !selectedGrant && !seats.data?.capacity ? Math.max(2, seats.data?.used ?? 0) : 1;
    const count = teamMode ? Math.max(min, quantity ?? selectedGrant?.seats ?? min) : 1;
    const { method, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId));
    const payment = usePaymentOrderFlow({
        onGranted: async () => {
            await Promise.all([client.invalidateQueries({ queryKey: ["membership", userId] }), client.invalidateQueries({ queryKey: ["team-seats", userId] }), client.invalidateQueries({ queryKey: ["wallet"] })]);
        },
    });
    const returned = useRef("");
    useEffect(() => {
        const id = params.get("paymentOrder");
        if (userId && id && id !== returned.current) {
            returned.current = id;
            void payment.showOrder(id);
            const next = new URLSearchParams(params);
            next.delete("paymentOrder");
            setParams(next, { replace: true });
        }
    }, [params, payment.showOrder, setParams, userId]);
    const source = userId ? member : catalog;
    const plans = (source.data?.plans ?? []).filter((plan) => (!teamMode || plan.creditsAtPurchase) && offer(plan, months).price > 0);
    const buy = (plan: MembershipPlan) => {
        const p = offer(plan, months);
        if (!userId) {
            navigate(`/login?next=${encodeURIComponent("/membership?" + params.toString())}`);
            return;
        }
        if (!method || !quote(p.price * count) || (teamMode && (!company || !seats.data || !teamsEnabled))) return;
        void payment.start(p.id, method.providerId, method.method, { expectedAmountFen: p.price * count, ...(teamMode && company ? { teamId: company.id, seatCount: count, seatRenewalId: selectedGrant?.orderId } : {}) });
    };
    const active = member.data?.subscriptions.find((s) => Date.parse(s.startsAt) <= Date.now() && Date.parse(s.endsAt) > Date.now());
    return (
        <WorkspacePage>
            <div className="mx-auto max-w-6xl space-y-5 pb-8">
                <PageHeader
                    title={t("creator.pricing")}
                    actions={
                        userId && (
                            <Link to="/wallet">
                                <Button>{t("creator.wallet")}</Button>
                            </Link>
                        )
                    }
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex gap-2">
                        {["creator.personal", "creator.team"].map((label, i) => (
                            <Button key={label} aria-pressed={teamMode === Boolean(i)} type={teamMode === Boolean(i) ? "primary" : "default"} onClick={() => setParam({ audience: i ? "team" : "", teamId: "" })}>
                                {t(label)}
                            </Button>
                        ))}
                    </div>
                    <div className="flex gap-2">
                        {periods.map((p) => (
                            <Button key={p.months} aria-pressed={months === p.months} type={months === p.months ? "primary" : "default"} onClick={() => setParam({ months: String(p.months) })}>
                                {t(p.label)}
                            </Button>
                        ))}
                    </div>
                </div>
                {teamMode && (
                    <section className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4">
                        {userId &&
                            teamsEnabled &&
                            (companies.length ? (
                                <Select
                                    aria-label={t("creator.company")}
                                    value={company?.id}
                                    options={companies.map((t) => ({ label: t.name, value: t.id }))}
                                    onChange={(id) => {
                                        setParam({ teamId: id });
                                        setRenewId("");
                                        setQuantity(null);
                                    }}
                                />
                            ) : (
                                teams.isSuccess && <Link to="/teams">{t("creator.newCompany")}</Link>
                            ))}
                        {userId && !teamsEnabled && <span>{t("creator.closedTeam")}</span>}
                        {seats.data && <span>{t("creator.capacity", { capacity: seats.data.capacity, used: seats.data.used })}</span>}
                        {Boolean(seats.data?.grants.length) && (
                            <Select
                                aria-label={t("creator.renew")}
                                value={selectedGrant?.orderId ?? ""}
                                options={[
                                    { value: "", label: t("creator.addSeats") },
                                    ...(seats.data?.grants ?? []).map((g) => ({ value: g.orderId, label: `${t("creator.renew")} ${g.planName} · ${t("creator.seatCount")} ${g.seats} · ${date(g.endsAt)}` })),
                                ]}
                                onChange={(v) => {
                                    setRenewId(v);
                                    setQuantity(null);
                                }}
                            />
                        )}
                        <label>
                            {t("creator.seatCount")} <InputNumber aria-label={t("creator.seatCount")} precision={0} min={min} max={1000} value={count} onChange={setQuantity} />
                        </label>
                        {(teams.error || seats.error) && <Alert type="error" title={(teams.error || seats.error)?.message} />}
                    </section>
                )}
                <div className="flex items-center justify-between gap-3">
                    <span>{t("creator.rate")}</span>
                    {userId && picker}
                </div>
                {source.isLoading ? (
                    <Spin />
                ) : source.isError ? (
                    <Alert type="error" title={source.error.message} action={<Button onClick={() => void source.refetch()}>{t("common.retry")}</Button>} />
                ) : plans.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {plans.map((plan) => {
                            const { price } = offer(plan, months);
                            return (
                                <article key={plan.id} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
                                    <h2 className="text-xl font-semibold">{plan.name}</h2>
                                    {plan.description && <p>{plan.description}</p>}
                                    <strong className="text-3xl">{formatPaymentAmount(price * count)}</strong>
                                    {quoteHint(price * count)}
                                    {teamMode && <span>{t("creator.perSeat", { price: formatPaymentAmount(price), count })}</span>}
                                    <span>
                                        {plan.creditsAtPurchase
                                            ? t(teamMode ? "creator.teamCredit" : "creator.personalCredit", { amount: (price * count).toLocaleString(i18n.language) })
                                            : t("creator.monthlyCredit", { amount: formatCredits(plan.monthlyCreditsMicrocredits) })}
                                    </span>
                                    {!teamMode && plan.concurrentTasks > 1 && <span>{t("creator.concurrent", { count: plan.concurrentTasks })}</span>}
                                    {!teamMode && plan.storageBytes > 0 && (
                                        <span>
                                            {formatStorageCapacity(plan.storageBytes)} {t("creator.storage")}
                                        </span>
                                    )}
                                    <Button className="mt-auto" type="primary" loading={payment.creating} disabled={Boolean(userId && (!quote(price * count) || (teamMode && (!seats.data || !teamsEnabled))))} onClick={() => buy(plan)}>
                                        {t(!userId ? "creator.login" : teamMode ? (selectedGrant ? "creator.renew" : "creator.buySeats") : "creator.buy")}
                                    </Button>
                                </article>
                            );
                        })}
                    </div>
                ) : (
                    <EmptyState description={t("creator.noPlans")} />
                )}
                {active && !teamMode && (
                    <p>
                        {t("creator.current")} {active.planName} · {t("creator.expiry")} {date(active.endsAt)}
                    </p>
                )}
                {!!member.data?.subscriptions.length && !teamMode && (
                    <section>
                        <h2 className="mb-2 font-semibold">{t("creator.history")}</h2>
                        {member.data.subscriptions.map((s) => (
                            <p key={s.id}>
                                {s.planName} · {date(s.startsAt)} – {date(s.endsAt)}
                                {s.nextGrantAt && ` · ${t("creator.nextCredit")} ${date(s.nextGrantAt)}`}
                            </p>
                        ))}
                    </section>
                )}
                {!!member.data?.lots.length && !teamMode && (
                    <section>
                        <h2 className="mb-2 font-semibold">{t("creator.lots")}</h2>
                        {member.data.lots.map((l) => (
                            <p key={l.id}>
                                {l.name} · {t("creator.available")} {formatCredits(l.availableMicrocredits)} · {t("creator.reserved")} {formatCredits(l.reservedMicrocredits)} · {t("creator.expiry")} {date(l.expiresAt)}
                            </p>
                        ))}
                    </section>
                )}
            </div>
            {payment.dialog}
        </WorkspacePage>
    );
}
