import { Alert, Button, InputNumber, Select, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { Check, ChevronRight, Layers3, Sparkles, UsersRound, Wallet } from "lucide-react";
import { InterfaceLanguageSelect } from "@/components/layout/interface-language-select";
import { PublishedMediaModels } from "@/components/layout/published-media-models";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { EmptyState } from "@/components/ui/product/empty-state";
import { usePaymentOrderFlow } from "@/components/payment/use-payment-order-flow";
import { usePurchaseMethod } from "@/components/payment/purchase-method-picker";
import { formatCredits } from "@/constant/credits";
import { getMembership, startHomeTrial, syncMembershipRenewal, type MembershipPlan } from "@/services/api/membership";
import { publicPlansQuery } from "./catalog";
import { discountPercent, displayPrice, offer, periodCredits, periods, type DisplayCurrency } from "./pricing-offers";
import { usePricingScenario } from "./pricing-models";
import { PlanCard } from "./plan-card";
import { parsePaymentRateMicros } from "@/lib/payment-options";
import "./pricing.css";
const CreditShop = lazy(() => import("./credit-shop"));
const PricingReferencePanel = lazy(() => import("./pricing-reference").then((module) => ({ default: module.PricingReferencePanel })));
const StudioProjects = lazy(() => import("./studio-projects"));
const ExistingRenewal = lazy(() => import("./renewal").then((m) => ({ default: m.ExistingRenewal })));
const RenewalOffer = lazy(() => import("./renewal").then((m) => ({ default: m.RenewalOffer })));
import { formatPaymentAmount } from "@/services/api/payments";
import { getTeamSeats, listTeams } from "@/services/api/teams";
import { useUserStore } from "@/stores/use-user-store";

export default function MembershipPage() {
    const { t, i18n } = useTranslation();
    const date = (s: string) => new Date(s).toLocaleDateString(i18n.language);
    const userId = useUserStore((s) => s.user?.id);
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
    const member = useQuery({ queryKey: ["membership", userId], queryFn: ({ signal }) => getMembership(signal), enabled: Boolean(userId) });
    const catalog = useQuery(publicPlansQuery);
    const exchangeRate = catalog.data?.usdCnyRate;
    const displayCurrency = parsePaymentRateMicros(exchangeRate) ? (params.get("currency") === "USD" ? "USD" : "CNY") : undefined;
    const money = (price: number, currency: DisplayCurrency = "CNY") => displayPrice(price, currency, displayCurrency, exchangeRate);
    const teams = useQuery({ queryKey: ["purchase-companies", userId], queryFn: ({ signal }) => listTeams(signal), enabled: Boolean(teamMode && userId && teamsEnabled) });
    const companies = (teams.data ?? []).filter((t) => !t.parentId && t.role === "owner");
    const company = companies.find((t) => t.id === params.get("teamId")) ?? companies[0];
    const seats = useQuery({ queryKey: ["team-seats", userId, company?.id], queryFn: ({ signal }) => getTeamSeats(company!.id, signal), enabled: Boolean(company && teamMode) });
    const [quantity, setQuantity] = useState<number | null>(null);
    const [renewId, setRenewId] = useState("");
    const selectedGrant = seats.data?.grants.find((g) => g.orderId === renewId);
    const min = !selectedGrant && !seats.data?.capacity ? Math.max(2, seats.data?.used ?? 0) : 1;
    const count = teamMode ? Math.max(min, quantity ?? selectedGrant?.seats ?? min) : 1;
    const catalogPlans = catalog.data?.plans ?? member.data?.plans;
    const plans = (catalogPlans ?? []).filter((plan) => (plan.family === "home") === homeMode && (!teamMode || plan.creditsAtPurchase) && offer(plan, months).price > 0);
    const standard = catalogPlans?.find((plan) => plan.family !== "home" && plan.monthlyAmountFen > 0 && plan.annualAmountFen > 0);
    const { method, methods, picker, quote, quoteHint } = usePurchaseMethod(Boolean(userId && !shopMode), homeMode ? plans[0]?.currency || "USD" : "CNY");
    const scenario = usePricingScenario(!shopMode && !homeMode);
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
            navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
            return;
        }
        if (!method || !quote(p.price * count) || (teamMode && (!company || !seats.data || !teamsEnabled))) return;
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
                        <button key={view} type="button" aria-pressed={view === (teamMode ? "team" : homeMode ? "home" : "personal")} onClick={() => setParam({ audience: view, purchase: "", teamId: "" })}>
                            {t("creator." + (view === "home" ? "studioPass" : view === "personal" ? "creatorMembership" : view))}
                        </button>
                    ))}
                </nav>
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
                {shopMode ? (
                    <Suspense fallback={<Spin />}>
                        <CreditShop displayCurrency={displayCurrency} exchangeRate={exchangeRate} />
                    </Suspense>
                ) : (
                    <>
                        {teamMode && userId && (
                            <section className="pricing-team-settings">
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
                                {(teams.error || seats.error) && <Alert type="error" title={(teams.error || seats.error)?.message} />}
                            </section>
                        )}
                        {!homeMode && userId && <div className="pricing-method">{picker}</div>}
                        {userId && member.isError && <Alert type="error" title={member.error.message} action={<Button onClick={() => void member.refetch()}>{t("common.retry")}</Button>} />}
                        {!catalogPlans && catalog.isPending ? (
                            <Spin />
                        ) : !catalogPlans && catalog.isError ? (
                            <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
                        ) : plans.length ? (
                            <div className={homeMode ? "pricing-studio" : "pricing-grid pricing-plans"}>
                                {homeMode && (
                                    <div className="pricing-studio-intro">
                                        <h2>{t("creator.byok")}</h2>
                                        <p>{t("creator.homeModelBilling")}</p>
                                        <Link to="/settings?section=channels" className="pricing-pack-link">
                                            {t("creator.projectModel")} <ChevronRight aria-hidden size={16} />
                                        </Link>
                                    </div>
                                )}
                                {plans.map((plan) => {
                                    const { price, id } = offer(plan, months);
                                    const total = price * count;
                                    const currency = plan.currency ?? "CNY";
                                    const settlement = userId ? quote(total) : { amountFen: total, currency };
                                    const checkout = (
                                        <>
                                            <Button
                                                className="pricing-primary"
                                                type="primary"
                                                loading={payment.creating}
                                                disabled={!id || Boolean(userId && (!settlement || (teamMode && (!company || !seats.data || !teamsEnabled))))}
                                                onClick={() => buy(plan)}
                                            >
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
                                                seatControl={
                                                    teamMode && (
                                                        <label>
                                                            {t("creator.seatCount")} <InputNumber aria-label={t("creator.seatCount")} precision={0} min={min} max={1000} value={count} onChange={setQuantity} />
                                                        </label>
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
                {!shopMode && !homeMode && plans.length > 0 && (
                    <Suspense fallback={null}>
                        <PricingReferencePanel initialCredits={periodCredits(plans[0], months, count)} scenario={scenario} />
                    </Suspense>
                )}
                {!shopMode && !homeMode && plans.length > 0 && (
                    <>
                        <section className="pricing-reference">
                            <h2>{t("creator.pricingRightsHeading")}</h2>
                            <div className="pricing-entitlement-grid">
                                <Link to="/canvas">
                                    <Layers3 aria-hidden size={19} />
                                    <h3>{t("nav.tools.canvas")}</h3>
                                    <p>{t("creator.aboutBillingEditing")}</p>
                                </Link>
                                <Link to="/toolbox">
                                    <Sparkles aria-hidden size={19} />
                                    <h3>{t("creator.aboutFeatureMedia")}</h3>
                                    <p>{t("creator.aboutBillingQuote")}</p>
                                </Link>
                                <Link to={teamMode ? "/teams" : "/wallet"}>
                                    {teamMode ? <UsersRound aria-hidden size={19} /> : <Wallet aria-hidden size={19} />}
                                    <h3>{t(teamMode ? "creator.sharedWallet" : "creator.accountWallet")}</h3>
                                    <p>{t(teamMode ? "creator.helpTeam" : "creator.pricingFaqCreditWhenAnswer")}</p>
                                </Link>
                            </div>
                        </section>
                        <section className="pricing-reference">
                            <h2>{t("creator.aboutModels")}</h2>
                            <PublishedMediaModels />
                        </section>
                    </>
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
