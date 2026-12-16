import { Alert, Button, InputNumber, Select, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { Check, ChevronRight, Minus, Plus, Wallet } from "lucide-react";
import { InterfaceLanguageSelect } from "@/components/layout/interface-language-select";
import { SessionRetryContext } from "@/components/auth/session-retry-context";
import { PublishedMediaModels } from "@/components/layout/published-media-models";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { formatCredits } from "@/constant/credits";
import { getMembership, startHomeTrial, syncMembershipRenewal, type MembershipPlan, type PublicPlans } from "@/services/api/membership";
import { publicPlansQuery } from "./catalog";
import { discountPercent, displayPrice, offer, periodCredits, periods, type DisplayCurrency } from "./pricing-offers";
import { usePricingScenario } from "./pricing-models";
import { PlanCard } from "./plan-card";
import { parsePaymentRateMicros } from "@/lib/payment-options";
import { teamKeys } from "@/lib/team-query-keys";
import { isStalledRead } from "@/services/api/request";
import "./pricing.css";
const CreditShop = lazy(() => import("./credit-shop"));
const PricingReferencePanel = lazy(() => import("./pricing-reference").then((module) => ({ default: module.PricingReferencePanel })));
const PricingStudioCalculator = lazy(() => import("./pricing-studio-calculator").then((module) => ({ default: module.PricingStudioCalculator })));
const StudioProjects = lazy(() => import("./studio-projects"));
const ExistingRenewal = lazy(() => import("./renewal").then((m) => ({ default: m.ExistingRenewal })));
const RenewalOffer = lazy(() => import("./renewal").then((m) => ({ default: m.RenewalOffer })));
import { formatPaymentAmount } from "@/services/api/payments";
import { getTeamSeats, listTeams } from "@/services/api/teams";
import { useUserStore } from "@/stores/use-user-store";

const MAX_TEAM_SEATS = 1000;

type PricingReadIssue = { label: string; message: string; fetching: boolean; refetch: () => void };

function PricingReadErrors({ issues }: { issues: PricingReadIssue[] }) {
    const { t } = useTranslation();
    const messages = new Map<string, string[]>();
    for (const { label, message } of issues) {
        messages.set(message, [...(messages.get(message) ?? []), label]);
    }
    return (
        <Alert
            type="error"
            title={Array.from(messages, ([message, labels]) => (
                <div key={message}>
                    {labels.join(" / ")} · {message}
                </div>
            ))}
            action={
                <Button loading={issues.some(({ fetching }) => fetching)} onClick={() => issues.forEach(({ refetch }) => void refetch())}>
                    {t("common.retry")}
                </Button>
            }
        />
    );
}

export default function MembershipPage() {
    const catalog = useQuery(publicPlansQuery);
    const userId = useUserStore((s) => (s.hydrated ? s.user?.id : undefined));
    // Keep the public request alive, but dispose of orders, QR codes and polls when the account changes.
    return <MembershipContent key={userId} userId={userId} catalog={catalog} />;
}

function MembershipContent({ userId, catalog }: { userId?: string; catalog: UseQueryResult<PublicPlans> }) {
    const { t, i18n } = useTranslation();
    const date = (s: string) => new Date(s).toLocaleDateString(i18n.language);
    const hydrated = useUserStore((s) => s.hydrated);
    const sessionRecovery = useContext(SessionRetryContext);
    const retrySession = !hydrated && sessionRecovery;
    const teamsEnabled = useUserStore((s) => s.features.teamsEnabled);
    const navigate = useNavigate();
    const location = useLocation();
    const client = useQueryClient();
    const [params, setParams] = useSearchParams();
    const shopMode = params.get("purchase") === "credits";
    const homeMode = !shopMode && params.get("audience") === "home";
    const teamMode = !shopMode && !homeMode && (params.get("audience") === "team" || Boolean(params.get("teamId")));
    const period = Number(params.get("months")) || 12;
    const months = homeMode ? 3 : periods.some((p) => p.months === period) ? period : 12;
    const setParam = (changes: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
        }
        setParams(next, { replace: true });
    };
    const needsMembership = !shopMode && (!teamMode || (catalog.isError && !catalog.data));
    const member = useQuery({
        queryKey: ["membership", userId],
        queryFn: ({ signal }) => getMembership(signal),
        enabled: Boolean(userId && needsMembership),
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
    });
    const exchangeRate = catalog.data?.usdCnyRate;
    const displayCurrency = parsePaymentRateMicros(exchangeRate) ? (params.get("currency") === "USD" ? "USD" : "CNY") : undefined;
    const money = (price: number, currency: DisplayCurrency = "CNY") => displayPrice(price, currency, displayCurrency, exchangeRate);
    const loadTeams = Boolean(teamMode && userId && teamsEnabled);
    const teams = useQuery({
        queryKey: teamKeys.list(userId || ""),
        queryFn: ({ signal }) => listTeams(signal),
        enabled: loadTeams,
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
    });
    const companies = loadTeams && teams.isSuccess ? teams.data.filter((t) => !t.parentId && t.role === "owner") : [];
    const teamId = params.get("teamId");
    const company = teamId ? companies.find((t) => t.id === teamId) : companies[0];
    const seats = useQuery({
        queryKey: ["team-seats", userId, company?.id],
        queryFn: ({ signal }) => getTeamSeats(company!.id, signal),
        enabled: Boolean(company),
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
    });
    const [quantities, setQuantities] = useState<Record<string, number | null>>({});
    const [renewId, setRenewId] = useState("");
    const [promoOpen, setPromoOpen] = useState(false);
    const [promoCode, setPromoCode] = useState("");
    const [benefitsExpanded, setBenefitsExpanded] = useState(false);
    const seatInfo = company && seats.isSuccess ? seats.data : undefined;
    const selectedGrant = seatInfo?.grants.find((g) => g.orderId === renewId);
    const min = !selectedGrant && !seatInfo?.capacity ? Math.max(2, seatInfo?.used ?? 0) : 1;
    const seatCountFor = (planId: string) => (teamMode ? Math.max(min, Math.min(MAX_TEAM_SEATS, quantities[planId] ?? selectedGrant?.seats ?? min)) : 1);
    const changeSeatCount = (planId: string, value: number | null) => setQuantities((current) => ({ ...current, [planId]: value }));
    const catalogPlans = catalog.data?.plans ?? (needsMembership ? member.data?.plans : undefined);
    const plans = (catalogPlans ?? []).filter((plan) => (plan.family === "home") === homeMode && (!teamMode || plan.creditsAtPurchase) && offer(plan, months).price > 0);
    const standard = catalogPlans?.find((plan) => plan.family !== "home" && plan.monthlyAmountFen > 0 && plan.annualAmountFen > 0);
    const { method, methods, picker, quote, quoteHint, channels } = usePurchaseMethod(Boolean(userId && !shopMode), homeMode ? plans[0]?.currency || "USD" : "CNY", catalog.isPending ? "" : catalog.isSuccess ? exchangeRate : undefined);
    // 后台重取时 React Query 仍保留上一轮成功数据。只有本轮前提全部确认后才允许下单。
    const prices = needsMembership && !catalog.data ? member : catalog;
    const teamReady = Boolean(seatInfo && (!renewId || selectedGrant) && [teams, seats, prices, channels].every((query) => query.isSuccess && query.fetchStatus === "idle"));
    const scenario = usePricingScenario(!shopMode && !homeMode);
    const issues: PricingReadIssue[] = [
        { label: t("creator.company"), query: loadTeams && teams },
        { label: t("creator.seatCount"), query: company && seats },
        { label: t("creator.method"), query: userId && channels },
        { label: t("creator.pricing"), query: catalog },
        { label: t("creator.creatorMembership"), query: needsMembership && userId && member },
        { label: `${t("creator.calculator")} / ${t("creator.pricingSupportedModels")}`, query: scenario.catalog },
    ].flatMap(({ label, query }) => (teamMode && query && query.isError ? [{ label, message: query.error.message, refetch: query.refetch, fetching: query.isFetching }] : []));
    if (retrySession) issues.unshift({ label: t("creator.login"), message: t("auth.login.sessionUnavailable"), fetching: false, refetch: retrySession });
    const showModelDetails = hydrated && !shopMode && !homeMode && plans.length > 0 && !(teamMode && scenario.catalog.isError);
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
    const buy = (plan: MembershipPlan, count: number) => {
        if (!hydrated) return;
        const p = offer(plan, months);
        if (!userId) {
            navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
            return;
        }
        if (!method || !quote(p.price * count) || (teamMode && !teamReady)) return;
        void payment.start(p.id, method.providerId, method.method, { expectedAmountFen: p.price * count, ...(teamMode && company ? { teamId: company.id, seatCount: count, seatRenewalId: selectedGrant?.orderId } : {}) });
    };
    const active = member.data?.subscriptions.find((s) => Date.parse(s.startsAt) <= Date.now() && Date.parse(s.endsAt) > Date.now());
    return (
        <WorkspacePage fluid className="pricing-page">
            <div className="pricing-layout">
                <div className="pricing-tools">
                    <span>{t("creator.pricingDisplay")}</span>
                    <div className="pricing-tools-controls">
                        {displayCurrency && (
                            <select aria-label={t("creator.displayCurrency")} value={displayCurrency} onChange={(e) => setParam({ currency: e.target.value })}>
                                <option value="CNY">CNY ¥</option>
                                <option value="USD">USD $</option>
                            </select>
                        )}
                        <InterfaceLanguageSelect showLabel />
                        {userId && (
                            <Link to="/wallet" aria-label={t("creator.wallet")} title={t("creator.wallet")}>
                                <Wallet size={18} />
                            </Link>
                        )}
                    </div>
                </div>
                <header className="pricing-banner">
                    <div>
                        <h1>{t("creator.pricingTitle")}</h1>
                        <strong>{t("creator.rate")}</strong>
                        {standard && (
                            <p>
                                {standard.name} · {t("creator.month")} {money(standard.monthlyAmountFen, standard.currency)} · {t("creator.year")} {money(standard.annualAmountFen, standard.currency)}
                            </p>
                        )}
                    </div>
                </header>
                <nav aria-label={t("creator.pricing")} className="pricing-audiences">
                    {(["personal", "team", "home"] as const).map((view) => (
                        <button
                            key={view}
                            type="button"
                            aria-pressed={view === (teamMode ? "team" : homeMode ? "home" : "personal")}
                            onClick={() => {
                                if (teamMode && view === "team") return;
                                setRenewId("");
                                setQuantities({});
                                setParam({ audience: view, purchase: "", teamId: "" });
                            }}
                        >
                            {t("creator." + (view === "home" ? "studioPass" : view === "personal" ? "creatorMembership" : view))}
                        </button>
                    ))}
                </nav>
                <div className="mx-auto mt-3 flex flex-col items-center gap-2">
                    <button type="button" className="text-xs font-medium text-foreground/65 underline underline-offset-4 hover:text-foreground" onClick={() => setPromoOpen((open) => !open)}>
                        有优惠码？
                    </button>
                    {promoOpen && (
                        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs">
                            <input
                                type="text"
                                value={promoCode}
                                onChange={(event) => setPromoCode(event.target.value)}
                                placeholder="优惠码（可选）"
                                className="h-8 w-44 rounded-lg border border-border bg-transparent px-2.5 text-xs outline-none focus:border-primary"
                            />
                            <Link to={userId ? "/wallet" : `/login?next=${encodeURIComponent("/wallet")}`} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 font-medium text-primary-foreground">
                                前往核销
                            </Link>
                            <span className="text-foreground/60">自动选择更省钱的优惠，不叠加。</span>
                        </div>
                    )}
                </div>
                {teamMode && (
                    <div className="mx-auto mt-4 grid w-full max-w-5xl gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        {[
                            ["共享积分池", "团队成员共用额度，按项目高效流转"],
                            ["角色与权限", "支持管理员、创作者与协作者分级管理"],
                            ["集中管理", "统一管理团队画布、资产库与工作流"],
                            ["统一账单与发票", "席位清晰可扩缩，企业采购更省心"],
                        ].map(([title, desc]) => (
                            <div key={title} className="rounded-xl border border-border bg-surface px-3.5 py-2.5">
                                <strong className="block text-sm font-semibold">{title}</strong>
                                <span className="text-xs text-foreground/65">{desc}</span>
                            </div>
                        ))}
                    </div>
                )}
                {!homeMode && (
                    <div className="pricing-switches">
                        <div aria-label={t("creator.billingPeriod")} role="group" className="pricing-periods">
                            {periods.map((p) => {
                                const savings = Math.max(0, ...plans.map((plan) => discountPercent(plan, p.months)));
                                return (
                                    <button key={p.months} type="button" aria-pressed={!shopMode && p.months === months} onClick={() => setParam({ months: String(p.months), purchase: "" })}>
                                        {savings > 0 && <small>{t("creator.savePercent", { percent: savings })}</small>}
                                        {t(p.label)}
                                    </button>
                                );
                            })}
                        </div>
                        <button type="button" className="pricing-pack-link" aria-pressed={shopMode} onClick={() => setParam({ purchase: "credits", teamId: "", audience: "" })}>
                            {t("creator.packLink")} <ChevronRight aria-hidden size={16} />
                        </button>
                    </div>
                )}
                {issues.length > 0 && <PricingReadErrors issues={issues} />}
                {shopMode ? (
                    <Suspense fallback={<Spin />}>
                        <CreditShop displayCurrency={displayCurrency} exchangeRate={exchangeRate} />
                    </Suspense>
                ) : (
                    <>
                        {teamMode && userId && (
                            <section className="pricing-team-settings">
                                {loadTeams && (teams.isPending || (company && seats.isPending)) && <Spin size="small" />}
                                {loadTeams &&
                                    (companies.length ? (
                                        <Select
                                            aria-label={t("creator.company")}
                                            placeholder={t("creator.company")}
                                            value={company?.id}
                                            options={companies.map((t) => ({ label: t.name, value: t.id }))}
                                            onChange={(id) => {
                                                setParam({ teamId: id });
                                                setRenewId("");
                                                setQuantities({});
                                            }}
                                        />
                                    ) : (
                                        teams.isSuccess && <Link to="/teams">{t("creator.newCompany")}</Link>
                                    ))}
                                {userId && !teamsEnabled && <span>{t("creator.closedTeam")}</span>}
                                {seatInfo && <span>{t("creator.capacity", { capacity: seatInfo.capacity, used: seatInfo.used })}</span>}
                                {seatInfo && renewId && !selectedGrant && (
                                    <Button
                                        onClick={() => {
                                            setRenewId("");
                                            setQuantities({});
                                        }}
                                    >
                                        {t("creator.addSeats")}
                                    </Button>
                                )}
                                {Boolean(seatInfo?.grants.length) && (
                                    <Select
                                        aria-label={t("creator.renew")}
                                        value={selectedGrant?.orderId ?? ""}
                                        options={[
                                            { value: "", label: t("creator.addSeats") },
                                            ...(seatInfo?.grants ?? []).map((g) => ({ value: g.orderId, label: `${t("creator.renew")} ${g.planName} · ${t("creator.seatCount")} ${g.seats} · ${date(g.endsAt)}` })),
                                        ]}
                                        onChange={(v) => {
                                            setRenewId(v);
                                            setQuantities({});
                                        }}
                                    />
                                )}
                            </section>
                        )}
                        {!homeMode && userId && !(teamMode && channels.isError) && <div className="pricing-method">{picker}</div>}
                        {userId && !teamMode && member.isError && <Alert type="error" title={member.error.message} action={<Button onClick={() => void member.refetch()}>{t("common.retry")}</Button>} />}
                        {!catalogPlans && catalog.isPending ? (
                            <Spin />
                        ) : !catalogPlans && catalog.isError ? (
                            !teamMode && <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
                        ) : plans.length ? (
                            <div className={homeMode ? "pricing-studio" : "pricing-grid pricing-plans"}>
                                {homeMode && (
                                    <div className="pricing-studio-intro">
                                        <h2>{t("creator.byok")}</h2>
                                        <p>{t("creator.homeModelBilling")}</p>
                                        <Link to="/api-keys" className="pricing-pack-link">
                                            {t("creator.projectModel")} <ChevronRight aria-hidden size={16} />
                                        </Link>
                                    </div>
                                )}
                                {plans.map((plan) => {
                                    const { price, id } = offer(plan, months);
                                    const count = seatCountFor(plan.id);
                                    const total = price * count;
                                    const currency = plan.currency ?? "CNY";
                                    const settlement = userId ? quote(total) : { amountFen: total, currency };
                                    const checkout = (
                                        <>
                                            <Button className="pricing-primary" type="primary" loading={payment.creating} disabled={!hydrated || !id || Boolean(userId && (!settlement || (teamMode && !teamReady)))} onClick={() => buy(plan, count)}>
                                                {t(!userId ? "creator.login" : teamMode ? (selectedGrant ? "creator.renew" : "creator.buySeats") : member.data?.renewalProvider && !homeMode ? "creator.oneTimePurchase" : "creator.buy")}
                                            </Button>
                                            {!homeMode && !teamMode && userId && member.data?.renewalProvider && (!member.data.renewal || ["CANCELLED", "EXPIRED"].includes(member.data.renewal.status)) && (
                                                <Button onClick={() => setRenewPlan(plan)}>{t("creator.automaticRenewal")}</Button>
                                            )}
                                        </>
                                    );
                                    if (!homeMode) {
                                        return (
                                            <PlanCard
                                                key={plan.id}
                                                plan={plan}
                                                months={months}
                                                seats={teamMode ? count : undefined}
                                                benefitsExpanded={benefitsExpanded}
                                                onToggleBenefits={() => setBenefitsExpanded((open) => !open)}
                                                seatControl={
                                                    teamMode && (
                                                        <div className="pricing-seat-stepper" role="group" aria-label={`${plan.name} · ${t("creator.seatCount")}`}>
                                                            <Button aria-label={t("creator.removeSeat")} disabled={count <= min} icon={<Minus size={16} />} onClick={() => changeSeatCount(plan.id, count - 1)} />
                                                            <InputNumber aria-label={t("creator.seatCount")} controls={false} precision={0} min={min} max={MAX_TEAM_SEATS} value={count} onChange={(value) => changeSeatCount(plan.id, value)} />
                                                            <Button aria-label={t("creator.addSeat")} disabled={count >= MAX_TEAM_SEATS} icon={<Plus size={16} />} onClick={() => changeSeatCount(plan.id, count + 1)} />
                                                        </div>
                                                    )
                                                }
                                                displayCurrency={displayCurrency}
                                                exchangeRate={exchangeRate}
                                                scenario={scenario}
                                                settlement={settlement}
                                                methods={methods}
                                                quoteHint={quoteHint(total)}
                                            >
                                                {checkout}
                                            </PlanCard>
                                        );
                                    }
                                    return (
                                        <article key={plan.id} className="pricing-card" data-plan={plan.id}>
                                            <div className="pricing-card-name">
                                                <h2>{plan.name}</h2>
                                            </div>
                                            {plan.description && <p>{plan.description}</p>}
                                            <div className="pricing-price-row">
                                                <strong className="pricing-amount">{money(total, currency)}</strong>
                                                <span title={t("creator.perPeriod", { months })}>/ {t(months === 12 ? "creator.yearUnit" : months === 3 ? "creator.quarterUnit" : "creator.monthUnit")}</span>
                                            </div>
                                            {months > 1 && <p>{t("creator.monthlyEquivalent", { amount: money(Math.round(total / months), currency) })}</p>}
                                            {displayCurrency && displayCurrency !== currency && <small>{t("creator.billingAmount", { amount: formatPaymentAmount(total, currency) })}</small>}
                                            <div className="pricing-card-actions">
                                                {userId && picker}
                                                {quoteHint(total)}
                                                {checkout}
                                                {userId && member.data?.home?.trialEligible && (
                                                    <Button loading={homeTrial.isPending} onClick={() => homeTrial.mutate()}>
                                                        {t("creator.startTrial")} · {t("creator.trialMonths", { months: member.data.home.trialMonths })}
                                                    </Button>
                                                )}
                                            </div>
                                            <div className="pricing-benefits">
                                                <h3>{t("creator.entitlements")}</h3>
                                                <ul>
                                                    <li>
                                                        <Check aria-hidden size={15} />
                                                        {t("creator.projectModel")}
                                                    </li>
                                                </ul>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState description={t("creator.noPlans")} />
                        )}
                        {homeMode && (
                            <Suspense fallback={null}>
                                <PricingStudioCalculator />
                            </Suspense>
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
                {showModelDetails && (
                    <Suspense fallback={null}>
                        <PricingReferencePanel initialCredits={periodCredits(plans[0], months, seatCountFor(plans[0].id))} scenario={scenario} />
                    </Suspense>
                )}
                <section className="pricing-faq">
                    <h2>{t("creator.faq")}</h2>
                    {(
                        [
                            ["faqPack", "faqPackAnswer"],
                            ["pricingFaqCreditWhen", "pricingFaqCreditWhenAnswer"],
                            ["aboutFaqCharge", "aboutBillingQuote"],
                            ["faqCredits", "aboutBillingFailed"],
                            ["faqTeam", "faqTeamAnswer"],
                            ["faqHome", "homeModelBilling"],
                        ] as const
                    ).map(([q, a]) => (
                        <details key={q}>
                            <summary>{t("creator." + q)}</summary>
                            <p>{t("creator." + a)}</p>
                        </details>
                    ))}
                </section>
                {showModelDetails && (
                    <section id="supported-models" className="mx-auto w-full max-w-5xl scroll-mt-24 px-6 py-12" aria-label={t("creator.pricingSupportedModels")}>
                        <div className="mb-6 border-b border-border/60 pb-4">
                            <h2 className="text-xl font-bold tracking-tight">{t("creator.pricingSupportedModels")}</h2>
                        </div>
                        <PublishedMediaModels pricing />
                    </section>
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
