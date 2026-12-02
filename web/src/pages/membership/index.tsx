import { Alert, Button, InputNumber, Select, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { formatCredits } from "@/constant/credits";
import { formatStorageCapacity } from "@/lib/account-storage-usage";
import { getMembership, startHomeTrial, syncMembershipRenewal, type MembershipPlan } from "@/services/api/membership";
import { publicPlansQuery } from "./catalog";
const CreditShop = lazy(() => import("./credit-shop"));
const StudioProjects = lazy(() => import("./studio-projects"));
const ExistingRenewal = lazy(() => import("./renewal").then((m) => ({ default: m.ExistingRenewal })));
const RenewalOffer = lazy(() => import("./renewal").then((m) => ({ default: m.RenewalOffer })));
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
    const shopMode = params.get("purchase") === "credits";
    const homeMode = !shopMode && params.get("audience") === "home";
    const teamMode = !shopMode && !homeMode && (params.get("audience") === "team" || Boolean(params.get("teamId")));
    const period = Number(params.get("months")) || 1;
    const months = homeMode ? 3 : periods.some((p) => p.months === period) ? period : 1;
    const setParam = (changes: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
        }
        setParams(next, { replace: true });
    };
    const member = useQuery({ queryKey: ["membership", userId], queryFn: ({ signal }) => getMembership(signal), enabled: Boolean(userId) });
    const catalog = useQuery({ ...publicPlansQuery, enabled: !userId && !shopMode });
    const teams = useQuery({ queryKey: ["purchase-companies", userId], queryFn: ({ signal }) => listTeams(signal), enabled: Boolean(teamMode && userId && teamsEnabled) });
    const companies = (teams.data ?? []).filter((t) => !t.parentId && t.role === "owner");
    const company = companies.find((t) => t.id === params.get("teamId")) ?? companies[0];
    const seats = useQuery({ queryKey: ["team-seats", userId, company?.id], queryFn: ({ signal }) => getTeamSeats(company!.id, signal), enabled: Boolean(company && teamMode) });
    const [quantity, setQuantity] = useState<number | null>(null);
    const [renewId, setRenewId] = useState("");
    const selectedGrant = seats.data?.grants.find((g) => g.orderId === renewId);
    const min = !selectedGrant && !seats.data?.capacity ? Math.max(2, seats.data?.used ?? 0) : 1;
    const count = teamMode ? Math.max(min, quantity ?? selectedGrant?.seats ?? min) : 1;
    const source = userId ? member : catalog;
    const plans = (source.data?.plans ?? []).filter((plan) => (plan.family === "home") === homeMode && (!teamMode || plan.creditsAtPurchase) && offer(plan, months).price > 0);
    const { method, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId && !shopMode), homeMode ? plans[0]?.currency || "USD" : "CNY");
    const [renewPlan, setRenewPlan] = useState<MembershipPlan | null>(null);
    const homeTrial = useMutation({ mutationFn: startHomeTrial, onSuccess: () => client.invalidateQueries({ queryKey: ["membership", userId] }) });
    const returnRenewalId = params.get("renewal");
    const returnedRenewal = useQuery({
        queryKey: ["membership-renewal-return", userId, returnRenewalId],
        enabled: Boolean(userId && returnRenewalId),
        queryFn: ({ signal }) => syncMembershipRenewal(returnRenewalId!, signal),
        staleTime: 0,
    });
    useEffect(() => {
        if (returnedRenewal.data && returnRenewalId) {
            void client.invalidateQueries({ queryKey: ["membership", userId] });
            const next = new URLSearchParams(params);
            next.delete("renewal");
            setParams(next, { replace: true });
        }
    }, [client, params, returnRenewalId, returnedRenewal.data, setParams, userId]);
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
                    <div className="flex flex-wrap gap-2">
                        {(["personal", "team", "home", "credits"] as const).map((view) => {
                            const active = view === (shopMode ? "credits" : homeMode ? "home" : teamMode ? "team" : "personal");
                            return (
                                <Button
                                    key={view}
                                    aria-pressed={active}
                                    type={active ? "primary" : "default"}
                                    onClick={() => setParam({ audience: view === "team" || view === "home" ? view : "", purchase: view === "credits" ? "credits" : "", teamId: "" })}
                                >
                                    {t("creator." + (view === "home" ? "studioPass" : view === "credits" ? "creditShop" : view))}
                                </Button>
                            );
                        })}
                    </div>
                    {!shopMode && !homeMode && (
                        <div className="flex gap-2">
                            {periods.map((p) => (
                                <Button key={p.months} aria-pressed={months === p.months} type={months === p.months ? "primary" : "default"} onClick={() => setParam({ months: String(p.months) })}>
                                    {t(p.label)}
                                </Button>
                            ))}
                        </div>
                    )}
                </div>
                {shopMode ? (
                    <>
                        <span>{t("creator.rate")}</span>
                        <Suspense fallback={<Spin />}>
                            <CreditShop />
                        </Suspense>
                    </>
                ) : (
                    <>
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
                            <span>{t(homeMode ? "creator.homeModelBilling" : "creator.rate")}</span>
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
                                            <strong className="text-3xl">
                                                {formatPaymentAmount(price * count, plan.currency)}
                                                {homeMode && <small className="ml-1 text-sm">{t("creator.quarter")}</small>}
                                            </strong>
                                            {quoteHint(price * count)}
                                            {teamMode && <span>{t("creator.perSeat", { price: formatPaymentAmount(price), count })}</span>}
                                            {!homeMode && (
                                                <span>
                                                    {plan.creditsAtPurchase
                                                        ? t(teamMode ? "creator.teamCredit" : "creator.personalCredit", { amount: (price * count).toLocaleString(i18n.language) })
                                                        : t("creator.monthlyCredit", { amount: formatCredits(plan.monthlyCreditsMicrocredits) })}
                                                </span>
                                            )}
                                            {!teamMode && plan.concurrentTasks > 1 && <span>{t("creator.concurrent", { count: plan.concurrentTasks })}</span>}
                                            {!teamMode && plan.storageBytes > 0 && (
                                                <span>
                                                    {formatStorageCapacity(plan.storageBytes)} {t("creator.storage")}
                                                </span>
                                            )}
                                            <Button className="mt-auto" type="primary" loading={payment.creating} disabled={Boolean(userId && (!quote(price * count) || (teamMode && (!seats.data || !teamsEnabled))))} onClick={() => buy(plan)}>
                                                {t(!userId ? "creator.login" : teamMode ? (selectedGrant ? "creator.renew" : "creator.buySeats") : member.data?.renewalProvider && !homeMode ? "creator.oneTimePurchase" : "creator.buy")}
                                            </Button>
                                            {!homeMode && !teamMode && userId && member.data?.renewalProvider && (!member.data.renewal || ["CANCELLED", "EXPIRED"].includes(member.data.renewal.status)) && (
                                                <Button onClick={() => setRenewPlan(plan)}>{t("creator.automaticRenewal")}</Button>
                                            )}
                                            {homeMode && userId && member.data?.home?.trialEligible && (
                                                <Button loading={homeTrial.isPending} onClick={() => homeTrial.mutate()}>
                                                    {t("creator.startTrial")}
                                                </Button>
                                            )}
                                        </article>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState description={t("creator.noPlans")} />
                        )}
                        {homeMode && homeTrial.isError && <Alert type="error" title={homeTrial.error.message} />}
                        {returnRenewalId && returnedRenewal.isError && <Alert type="error" title={returnedRenewal.error.message} action={<Button onClick={() => void returnedRenewal.refetch()}>{t("common.retry")}</Button>} />}
                        {homeMode && userId && member.data?.home?.active && (
                            <>
                                {member.data.home.endsAt && (
                                    <p>
                                        {t("creator.studioPass")} · {t("creator.expiry")} {date(member.data.home.endsAt)}
                                    </p>
                                )}
                                <Suspense fallback={<Spin />}>
                                    <StudioProjects userId={userId} />
                                </Suspense>
                            </>
                        )}
                        {!homeMode && !teamMode && userId && member.data?.renewal && (
                            <Suspense fallback={<Spin />}>
                                <ExistingRenewal renewal={member.data.renewal} userId={userId} />
                            </Suspense>
                        )}
                        {active && !homeMode && !teamMode && (
                            <p>
                                {t("creator.current")} {active.planName} · {t("creator.expiry")} {date(active.endsAt)}
                            </p>
                        )}
                        {!!member.data?.subscriptions.length && !homeMode && !teamMode && (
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
                        {!!member.data?.lots.length && !homeMode && !teamMode && (
                            <section>
                                <h2 className="mb-2 font-semibold">{t("creator.lots")}</h2>
                                {member.data.lots.map((l) => (
                                    <p key={l.id}>
                                        {l.name} · {t("creator.available")} {formatCredits(l.availableMicrocredits)} · {t("creator.reserved")} {formatCredits(l.reservedMicrocredits)} · {t("creator.expiry")} {date(l.expiresAt)}
                                    </p>
                                ))}
                            </section>
                        )}
                    </>
                )}
            </div>
            {payment.dialog}
            {renewPlan && userId && (
                <Suspense fallback={<Spin />}>
                    <RenewalOffer key={renewPlan.id} productId={offer(renewPlan, months).id} price={offer(renewPlan, months).price} name={renewPlan.name} months={months} userId={userId} onClose={() => setRenewPlan(null)} />
                </Suspense>
            )}
        </WorkspacePage>
    );
}
