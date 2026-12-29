import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Input, Skeleton } from "antd";
import { ArrowDown, ArrowLeft, Check, Coins, Copy, CreditCard, Gift, RefreshCw, UserCheck, Users } from "lucide-react";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { PageHeader, PaginationBar, WorkspacePage } from "@/components/layout/workspace-page";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { ApiError } from "@/services/api/request";
import { authPageURL } from "@/lib/auth-entry";
import { formatReferralCredits, formatReferralRate, formatReferralYuan, getPublicReferral, getReferralOverview, listReferralCommissions, listReferralInvitees, listReferralRewards, referralLink } from "@/services/api/referral";
import { useUserStore } from "@/stores/use-user-store";
import "./referral-page.css";
import { ReferralActivity } from "./referral-activity";
import { referralRewardLabel } from "@/lib/referral-reward-labels";

type RecordTab = "invitees" | "commissions";

const PAGE_SIZE = 20;

export default function ReferralPage() {
    const { t, locale } = useInterfaceTranslation();
    const { t: translate } = useTranslation();
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const referralAvailable = useUserStore((state) => state.referralAvailable);
    const hydrated = useUserStore((state) => state.hydrated);
    const userId = useUserStore((state) => state.user?.id);
    const personalRewards = useQuery({ queryKey: ["referral-activity", userId, false, 1], queryFn: () => listReferralRewards(1), enabled: hydrated && Boolean(userId) && !referralAvailable });
    const publicPolicy = useQuery({ queryKey: ["referral", "public-policy"], queryFn: getPublicReferral, enabled: !userId });
    const [tab, setTab] = useState<RecordTab>("invitees");
    const [page, setPage] = useState(1);
    const enabled = Boolean(userId && referralAvailable);
    const overview = useQuery({ queryKey: ["referral", "overview", userId], queryFn: getReferralOverview, enabled });
    const invitees = useQuery({ queryKey: ["referral", "invitees", userId, page], queryFn: () => listReferralInvitees({ page, pageSize: PAGE_SIZE }), enabled: enabled && tab === "invitees" });
    const commissions = useQuery({ queryKey: ["referral", "commissions", userId, page], queryFn: () => listReferralCommissions({ page, pageSize: PAGE_SIZE }), enabled: enabled && tab === "commissions" });

    if (!userId) {
        const policy = publicPolicy.data;
        const rateBasisPoints = policy?.commissionRateBasisPoints ?? 1000;
        const rewards = policy?.rewards;
        const rewardWord = (key: Parameters<typeof referralRewardLabel>[1]) => referralRewardLabel(locale, key);
        const loginHref = authPageURL("login", "/referral");
        if (publicPolicy.isSuccess && !policy?.available && !referralAvailable) {
            return <Navigate to="/home" replace />;
        }
        return (
            <WorkspacePage className="referral-page" fluid>
                <div className="referral-page-shell">
                    <PageHeader
                        title={translate("creator.inviteCredits")}
                        description={t("followupUi.referralDescription")}
                        actions={
                            <Link className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground" to={loginHref}>
                                登录获取我的专属邀请链接
                            </Link>
                        }
                    />
                    <div className="mt-4 grid gap-4">
                        {publicPolicy.isPending ? (
                            <Skeleton active paragraph={{ rows: 4 }} />
                        ) : (
                            <>
                                <section className="referral-invitation-hero" aria-label={translate("creator.inviteCredits")}>
                                    <h2>{translate("creator.referralHeadline")}</h2>
                                    <div className="referral-invitation-rewards">
                                        <div className="referral-invitation-reward">
                                            <span>
                                                <Users size={15} />
                                                {translate("creator.inviterReceives")}
                                            </span>
                                            <strong>{formatReferralRate(Math.max(rateBasisPoints, ...(rewards?.tiers || []).map((tier) => tier.rateBasisPoints)))}</strong>
                                            <p>
                                                <Check size={14} />
                                                {t("followupUi.referralRate", { rate: formatReferralRate(rateBasisPoints) })}
                                            </p>
                                            {!!rewards?.registrationCredits && (
                                                <p>
                                                    <Check size={14} />
                                                    {rewardWord("registration")} {rewards.registrationCredits.toLocaleString(locale)} {t("credits")}
                                                </p>
                                            )}
                                        </div>
                                        <div className="referral-invitation-reward">
                                            <span>
                                                <Gift size={15} />
                                                {translate("creator.friendReceives")}
                                            </span>
                                            <strong>{rewards?.welcomeCredits ? `${rewards.welcomeCredits.toLocaleString(locale)} ${t("credits")}` : "专属新手创作积分"}</strong>
                                            {rewards?.firstOrderRateBasisPoints ? (
                                                <p>
                                                    <Check size={14} />
                                                    {rewardWord("first_order")} {formatReferralRate(rewards.firstOrderRateBasisPoints)} · {rewardWord("cap")} {rewards.firstOrderCapCredits.toLocaleString(locale)} {t("credits")}
                                                </p>
                                            ) : (
                                                <p>
                                                    <Check size={14} />
                                                    通过你的专属链接注册即可绑定好友关系并享受平台福利
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </section>
                                <section className="referral-page-link-card" aria-label={t("followupUi.myReferralLink")}>
                                    <h2>{t("followupUi.myReferralLink")}</h2>
                                    <p className="text-sm text-foreground/70">登录后即可立即生成你的专属邀请链接和邀请码，实时查看邀请人数与积分返佣明细。</p>
                                    <div className="mt-2">
                                        <Link className="inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90" to={loginHref}>
                                            立即登录生成专属链接
                                        </Link>
                                    </div>
                                </section>
                                <section className="referral-page-link-card">
                                    <h2>{translate("creator.referralFlow")}</h2>
                                    <ol className="referral-steps">
                                        <li>{translate("creator.referralShareStep")}</li>
                                        <li>{translate("creator.referralRegisterStep")}</li>
                                        <li>{translate("creator.referralPurchaseStep")}</li>
                                    </ol>
                                </section>
                                {rewards?.tiers?.length ? (
                                    <section className="referral-page-link-card">
                                        <h2>{translate("creator.referralTiers")}</h2>
                                        <ul className="referral-steps">
                                            {[{ paidFriends: 0, rateBasisPoints }, ...rewards.tiers].map((tier) => (
                                                <li key={tier.paidFriends}>
                                                    <strong>{formatReferralRate(tier.rateBasisPoints)}</strong>
                                                    <span>{translate("creator.referralTierThreshold", { count: tier.paidFriends })}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                ) : null}
                                <section className="referral-page-link-card">
                                    <h2>{translate("creator.referralRules")}</h2>
                                    <details className="pt-2" open>
                                        <summary className="cursor-pointer">{translate("creator.referralWhichOrders")}</summary>
                                        <p className="mt-2">{t("followupUi.referralRule")}</p>
                                    </details>
                                    <details className="pt-2">
                                        <summary className="cursor-pointer">{translate("creator.referralCreditsRules")}</summary>
                                        <div className="mt-2 flex flex-wrap gap-4 text-sm">
                                            <Link className="underline underline-offset-4" to="/pricing">
                                                {translate("creator.pricing")}
                                            </Link>
                                            <Link className="underline underline-offset-4" to="/legal/refund">
                                                {translate("creator.refundPolicy")}
                                            </Link>
                                        </div>
                                    </details>
                                </section>
                            </>
                        )}
                    </div>
                </div>
            </WorkspacePage>
        );
    }

    if (hydrated && !referralAvailable) {
        if (personalRewards.isPending)
            return (
                <WorkspacePage>
                    <Skeleton active />
                </WorkspacePage>
            );
        if (personalRewards.error || personalRewards.data?.total)
            return (
                <WorkspacePage className="referral-page">
                    <ReferralActivity />
                </WorkspacePage>
            );
        return <Navigate to="/home" replace />;
    }
    const forbidden = overview.error instanceof ApiError && overview.error.status === 403;
    if (forbidden) return <Navigate to="/home" replace />;

    const data = overview.data;
    const rewards = data?.rewards;
    const rewardWord = (key: Parameters<typeof referralRewardLabel>[1]) => referralRewardLabel(locale, key);
    const link = data ? referralLink(data.code) : "";
    const copy = async (value: string, label: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t("followupUi.copiedName", { name: label }));
        } catch {
            message.error(t("followupUi.copyManually"));
        }
    };
    const refresh = () => {
        void overview.refetch();
        void (tab === "invitees" ? invitees.refetch() : commissions.refetch());
        void queryClient.invalidateQueries({ queryKey: ["referral-activity", userId, false] });
    };
    const records = tab === "invitees" ? invitees : commissions;
    const total = records.data?.total ?? 0;

    return (
        <WorkspacePage className="studio-collection-page referral-page" fluid>
            <div className="referral-page-shell">
                <PageHeader
                    title={translate("creator.inviteCredits")}
                    description={t("followupUi.referralDescription")}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <Link className="referral-page-back" to="/settings?section=profile">
                                <ArrowLeft size={15} />
                                {translate("creator.referralReturn")}
                            </Link>
                            <Button className="referral-page-refresh" icon={<RefreshCw className="size-3.5" />} loading={overview.isFetching} onClick={refresh}>
                                {t("storageUi.refresh")}
                            </Button>
                        </div>
                    }
                />
                <div className="referral-page-content mt-4 grid gap-4">
                    {overview.isPending ? (
                        <Skeleton active paragraph={{ rows: 4 }} />
                    ) : overview.error ? (
                        <div role="alert" className="referral-page-link-card">
                            <p>{overview.error instanceof Error ? overview.error.message : t("followupUi.referralReadFailed")}</p>
                            <div>
                                <Button onClick={() => void overview.refetch()}>{t("authRetry")}</Button>
                            </div>
                        </div>
                    ) : data ? (
                        <>
                            <section className="referral-invitation-hero" aria-label={translate("creator.inviteCredits")}>
                                <h2>{translate("creator.referralHeadline")}</h2>
                                <div className="referral-invitation-rewards">
                                    <div className="referral-invitation-reward">
                                        <span>
                                            <Users size={15} />
                                            {translate("creator.inviterReceives")}
                                        </span>
                                        <strong>{formatReferralRate(Math.max(data.commissionRateBasisPoints, ...(rewards?.tiers || []).map((tier) => tier.rateBasisPoints)))}</strong>
                                        <p>
                                            <Check size={14} />
                                            {t("followupUi.referralRate", { rate: formatReferralRate(data.commissionRateBasisPoints) })}
                                        </p>
                                        {!!rewards?.registrationCredits && (
                                            <p>
                                                <Check size={14} />
                                                {rewardWord("registration")} {rewards.registrationCredits.toLocaleString(locale)} {t("credits")}
                                            </p>
                                        )}
                                    </div>
                                    {rewards && (rewards.welcomeCredits > 0 || rewards.firstOrderRateBasisPoints > 0) ? (
                                        <div className="referral-invitation-reward">
                                            <span>
                                                <Gift size={15} />
                                                {translate("creator.friendReceives")}
                                            </span>
                                            {rewards.welcomeCredits > 0 && (
                                                <strong>
                                                    {rewards.welcomeCredits.toLocaleString(locale)} {t("credits")}
                                                </strong>
                                            )}
                                            {rewards.firstOrderRateBasisPoints > 0 && (
                                                <p>
                                                    <Check size={14} />
                                                    {rewardWord("first_order")} {formatReferralRate(rewards.firstOrderRateBasisPoints)} · {rewardWord("cap")} {rewards.firstOrderCapCredits.toLocaleString(locale)} {t("credits")}
                                                </p>
                                            )}
                                        </div>
                                    ) : null}
                                </div>
                            </section>
                            <section className="referral-page-link-card" aria-label={t("followupUi.myReferralLink")}>
                                <h2>{t("followupUi.myReferralLink")}</h2>
                                <div className="referral-page-link-row">
                                    <Input readOnly value={link} aria-label={t("followupUi.referralLink")} onFocus={(event) => event.currentTarget.select()} />
                                    <Button type="primary" icon={<Copy className="size-3.5" />} onClick={() => void copy(link, t("followupUi.referralLink"))}>
                                        {t("galleryCopyLink")}
                                    </Button>
                                </div>
                                <p>
                                    {t("followupUi.referralCode")} <span className="referral-page-code font-semibold">{data.code}</span>
                                    <Button type="link" size="small" onClick={() => void copy(data.code, t("followupUi.referralCode"))}>
                                        {t("agentLocalUiCopy")}
                                    </Button>
                                </p>
                            </section>
                            <section className="referral-page-link-card">
                                <h2>{translate("creator.referralFlow")}</h2>
                                <ol className="referral-steps">
                                    <li>{translate("creator.referralShareStep")}</li>
                                    <li>{translate("creator.referralRegisterStep")}</li>
                                    <li>{translate("creator.referralPurchaseStep")}</li>
                                </ol>
                            </section>
                            {rewards?.tiers?.length ? (
                                <section className="referral-page-link-card">
                                    <h2>{translate("creator.referralTiers")}</h2>
                                    <ul className="referral-steps">
                                        {[{ paidFriends: 0, rateBasisPoints: data.commissionRateBasisPoints }, ...rewards.tiers].map((tier) => (
                                            <li key={tier.paidFriends}>
                                                <strong>{formatReferralRate(tier.rateBasisPoints)}</strong>
                                                <span>{translate("creator.referralTierThreshold", { count: tier.paidFriends })}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ) : null}
                            <h2 className="mt-3 text-xl font-semibold">{translate("creator.referralResults")}</h2>
                            <section className="referral-page-stats" aria-label={t("followupUi.referralEarnings")}>
                                <Stat icon={Users} label={t("followupUi.invitedRegistrations")} value={t("followupUi.peopleCount", { count: data.stats.inviteeCount })} />
                                <Stat icon={UserCheck} label={t("followupUi.payingInvitees")} value={t("followupUi.peopleCount", { count: data.stats.paidInviteeCount })} />
                                <Stat icon={CreditCard} label={t("followupUi.referredPurchases")} value={formatReferralYuan(data.stats.orderAmountFen)} />
                                <Stat icon={Coins} label={t("followupUi.totalReferralCredits")} value={formatReferralCredits(data.stats.commissionMicrocredits)} />
                            </section>
                            <a href="#referral-records" className="referral-page-back w-fit">
                                {translate("creator.referralFullStats")} <ArrowDown size={14} aria-hidden />
                            </a>
                        </>
                    ) : null}
                    <section id="referral-records" className="referral-page-records" aria-label={t("followupUi.referralRecords")}>
                        <SegmentedControl<RecordTab>
                            ariaLabel={t("followupUi.referralRecordType")}
                            size="sm"
                            value={tab}
                            options={[
                                { value: "invitees", label: t("followupUi.invitationRecords") },
                                { value: "commissions", label: t("followupUi.commissionRecords") },
                            ]}
                            onChange={(next) => {
                                setTab(next);
                                setPage(1);
                            }}
                        />
                        <div className="mt-2">
                            {records.isPending ? (
                                <Skeleton active paragraph={{ rows: 3 }} title={false} />
                            ) : records.error ? (
                                <div className="referral-page-empty">{records.error instanceof Error ? records.error.message : t("followupUi.recordsReadFailed")}</div>
                            ) : tab === "invitees" ? (
                                invitees.data?.invitees.length ? (
                                    invitees.data.invitees.map((item, index) => (
                                        <div key={`${item.createdAt}-${index}`} className="referral-page-record-row">
                                            <div>
                                                {item.name}
                                                <small>{t("followupUi.registeredAt", { time: formatTime(item.createdAt, locale) })}</small>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <div className="referral-page-empty">{t("followupUi.noInvitees")}</div>
                                )
                            ) : commissions.data?.commissions.length ? (
                                commissions.data.commissions.map((item) => (
                                    <div key={item.id} className="referral-page-record-row">
                                        <div>
                                            {item.inviteeName} {t("storageUi.tabTopup")} {formatReferralYuan(item.orderAmountFen)} ({formatReferralCredits(item.orderCreditsMicrocredits)} {t("credits")})
                                            <small>
                                                {formatTime(item.createdAt, locale)} · {t("followupUi.commissionRate", { rate: formatReferralRate(item.rateBasisPoints) })}
                                            </small>
                                        </div>
                                        <b>+{formatReferralCredits(item.commissionMicrocredits)}</b>
                                    </div>
                                ))
                            ) : (
                                <div className="referral-page-empty">{t("followupUi.noCommission")}</div>
                            )}
                        </div>
                        {total > PAGE_SIZE ? <PaginationBar current={page} pageSize={PAGE_SIZE} total={total} pageSizeOptions={[PAGE_SIZE]} onChange={(next) => setPage(next)} /> : null}
                    </section>
                    {data ? (
                        <section className="referral-page-link-card">
                            <h2>{translate("creator.referralRules")}</h2>
                            {rewards && (rewards.registrationCredits > 0 || rewards.welcomeCredits > 0) ? (
                                <details className="pt-2">
                                    <summary className="cursor-pointer">{translate("creator.referralRegistrationRules")}</summary>
                                    {rewards.registrationCredits > 0 ? (
                                        <p className="mt-2">
                                            {translate("creator.inviterReceives")} · {rewards.registrationCredits.toLocaleString(locale)} {t("credits")}
                                        </p>
                                    ) : null}
                                    {rewards.welcomeCredits > 0 ? (
                                        <p className="mt-2">
                                            {translate("creator.friendReceives")} · {rewards.welcomeCredits.toLocaleString(locale)} {t("credits")}
                                        </p>
                                    ) : null}
                                    {rewards.effectiveAt ? <p className="mt-2">{translate("creator.referralEffectiveAt", { date: formatTime(rewards.effectiveAt, locale) })}</p> : null}
                                </details>
                            ) : null}
                            <details className="pt-2">
                                <summary className="cursor-pointer">{translate("creator.referralWhichOrders")}</summary>
                                <p className="mt-2">{t("followupUi.referralRule")}</p>
                                {rewards?.holdDays ? <p className="mt-2">{translate("creator.referralHoldDays", { count: rewards.holdDays })}</p> : null}
                            </details>
                            <details className="pt-2">
                                <summary className="cursor-pointer">{translate("creator.referralCreditsRules")}</summary>
                                <div className="mt-2 flex flex-wrap gap-4 text-sm">
                                    <Link className="underline underline-offset-4" to="/wallet">
                                        {translate("creator.wallet")}
                                    </Link>
                                    <Link className="underline underline-offset-4" to="/legal/refund">
                                        {translate("creator.refundPolicy")}
                                    </Link>
                                </div>
                            </details>
                        </section>
                    ) : null}
                    {data ? <ReferralActivity policy={rewards} /> : null}
                </div>
            </div>
        </WorkspacePage>
    );
}

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Users }) {
    return (
        <div className="referral-page-stat">
            <span>
                {label}
                <Icon className="size-4" aria-hidden />
            </span>
            <strong>{value}</strong>
        </div>
    );
}

function formatTime(value: string, locale: string) {
    return new Date(value).toLocaleString(locale, { hour12: false });
}
