import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, ChevronRight, ChevronUp, Gift, Sparkles } from "lucide-react";
import { Link } from "react-router";
import { PaymentBrandIcon } from "@/components/payment-brand-icons";
import { formatCredits } from "@/constant/credits";
import { formatStorageCapacity } from "@/lib/account-storage-usage";
import type { PaymentOption, estimatePaymentCharge } from "@/lib/payment-options";
import type { MembershipPlan } from "@/services/api/membership";
import { formatPaymentAmount } from "@/services/api/payments";
import { discountPercent, displayPrice, offer, periodCredits, type DisplayCurrency } from "./pricing-offers";
import { tierLabel, type PricingScenario } from "./pricing-models";

const COMMON_TOOL_BENEFITS = ["视频生成：Seedance、Kling、Wan、MiniMax 全流程创作", "图片生成：Seedream、Nano Banana 与多模态图片精修", "脚本与策划：故事大纲、分镜脚本、镜头清单与提示词", "参考素材、生成结果与修改版本在同一画布中延续创作"] as const;

const MECHANISM_BENEFITS = [
    "模型生成消耗共用同一积分余额；不包含独立模型会员，也不承诺无限生成",
    "模型、规格与积分消耗在每次生成前清晰确认",
    "生成失败时自动全额退回预留积分",
    "生成结果可一键加入无限画布，任务中心实时同步状态",
    "支持将成片与素材保存至个人资产库或本地目录",
] as const;

const EXCLUSIVE_FEATURES = ["全能视频 Agent", "世界引擎", "脚本策划", "智能分镜（Kling3.0/O3）", "9/4/25 宫格生成", "宫格切分", "镜头聚焦", "多模态主体库", "视频剪辑", "720 度全景"] as const;

function tierExclusiveBenefits(planId: string, seats?: number): string[] {
    if (seats) {
        return ["团队共享积分池，跨项目灵活动态分配额度", "多席位协同编辑画布、资产库与角色库", "管理员可统一查看消费账单与成员权限"];
    }
    if (planId.includes("ultimate")) {
        return ["高并发批量商业短剧与广告成片生产优先调度", "支持大规模多镜头预算与多版本审阅审批流", "享全站最低单积分成本与专属商务技术支持"];
    }
    if (planId.includes("deluxe") || planId.includes("pro") || planId.includes("advanced")) {
        return ["更高并发与首尾帧精准匹配，适合连续剧集制作", "支持高频多镜头分镜推演与多参考角色一致性生成", "优先体验最新上线视频模型与画布高级工具"];
    }
    return ["适合个人创作者起稿、故事测试与轻量图生视频", "完整解锁无限画布、AI 视频模板与内容工具箱"];
}

type PlanCardProps = {
    plan: MembershipPlan;
    months: number;
    seats?: number;
    benefitsExpanded?: boolean;
    onToggleBenefits?: () => void;
    seatControl?: ReactNode;
    displayCurrency?: DisplayCurrency;
    exchangeRate?: string;
    scenario: PricingScenario;
    settlement: ReturnType<typeof estimatePaymentCharge>;
    methods: PaymentOption[];
    quoteHint: ReactNode;
    children: ReactNode;
};

export function PlanCard({ plan, months, seats, benefitsExpanded = false, onToggleBenefits, seatControl, displayCurrency, exchangeRate, scenario, settlement, methods, quoteHint, children }: PlanCardProps) {
    const { t, i18n } = useTranslation();
    const format = (value: number) => value.toLocaleString(i18n.language);
    const count = seats ?? 1;
    const { price } = offer(plan, months);
    const currency = plan.currency ?? "CNY";
    const money = (amount: number) => displayPrice(amount, currency, displayCurrency, exchangeRate);
    const perSeatAllowance = periodCredits(plan, months, 1);
    const allowance = periodCredits(plan, months, count);
    const unit = t(months === 12 ? "creator.yearUnit" : months === 3 ? "creator.quarterUnit" : "creator.monthUnit");
    const savings = discountPercent(plan, months);
    const model = scenario.model;
    const tier = scenario.tier;
    const example = scenario.example;
    const modelName = model?.displayName || model?.modelKey;
    const spec = tier ? tierLabel(tier, "") : "";
    const sample = [modelName, spec && !modelName?.toLowerCase().includes(spec.toLowerCase()) && spec, example?.seconds && !tier?.selector?.videoSeconds && !tier?.videoSeconds && `${example.seconds} s`].filter(Boolean).join(" · ");
    const sampleCost = scenario.catalog.isError ? undefined : example?.unit;
    const estimatedOutputs = sampleCost ? format(Math.floor((allowance * 1_000_000) / sampleCost)) : "";
    const featured = ["yingxue-creator-deluxe", "yingxue-creator-ultimate"].includes(plan.id);
    const benefits = [
        t(seats ? "creator.sharedWallet" : "creator.accountWallet"),
        seats ? t("creator.perSeat", { price: money(price), count }) : t("creator.concurrent", { count: plan.concurrentTasks }),
        ...(!seats && plan.storageBytes > 0 ? [formatStorageCapacity(plan.storageBytes) + " " + t("creator.storage")] : []),
    ];
    const tierExtras = tierExclusiveBenefits(plan.id, seats);

    return (
        <article className="pricing-card pricing-plan-card" data-plan={plan.id}>
            {featured && sampleCost ? (
                <div className="pricing-plan-banner">
                    <span>{sample}</span>
                    <strong>{t("creator.modelUnit", { amount: formatCredits(sampleCost) })}</strong>
                </div>
            ) : (
                <div className="pricing-plan-banner-space" aria-hidden />
            )}
            <div className="pricing-plan-body">
                <div className="pricing-card-name">
                    <h2>{plan.name}</h2>
                    {savings > 0 && <span className="pricing-saving">{t("creator.savePercent", { percent: savings })}</span>}
                </div>
                <div className="pricing-price-row">
                    <strong className="pricing-amount">{money(price)}</strong>
                    <span title={t("creator.perPeriod", { months })}>
                        / {unit}
                        {seats && " / " + t("creator.seatUnit")}
                    </span>
                </div>
                {savings > 0 && <s className="pricing-original-price">{money(plan.monthlyAmountFen * months)}</s>}
                {months > 1 && <p className="pricing-month-equivalent">{t("creator.monthlyEquivalent", { amount: money(Math.round(price / months)) })}</p>}
                <div className="pricing-plan-allowance">
                    <p className="pricing-period-credits">
                        <strong>{format(seats ? perSeatAllowance : allowance)}</strong>
                        <span>{t("creator.planCreditUnit", { unit })}</span>
                        {seats ? <span> / {t("creator.seatUnit")}</span> : null}
                    </p>
                    <p>{plan.creditsAtPurchase ? t(seats ? "creator.teamCredit" : "creator.personalCredit", { amount: format(allowance) }) : t("creator.monthlyCredit", { amount: formatCredits(plan.monthlyCreditsMicrocredits) })}</p>
                </div>
                <div className="pricing-plan-estimate" aria-live="polite">
                    {sampleCost ? (
                        <>
                            <strong>{t(model?.capability === "video" ? "creator.estimatedVideos" : "creator.estimatedImages", { count: estimatedOutputs })}</strong>
                            <span>{sample}</span>
                            <span>{t("creator.modelUnit", { amount: formatCredits(sampleCost) })}</span>
                            <small>{t("creator.modelSampleNote")}</small>
                        </>
                    ) : (
                        <span>{t(scenario.catalog.isPending ? "creator.modelQuoteLoading" : model || scenario.catalog.isError ? "creator.usagePricing" : "creator.noModels")}</span>
                    )}
                </div>
                <div className="pricing-card-actions">
                    {plan.description && <p>{plan.description}</p>}
                    {seats && (
                        <div className="pricing-seat-total">
                            {seatControl}
                            <span>
                                {t("creator.perSeat", { price: money(price), count })} · {money(price * count)}
                            </span>
                        </div>
                    )}
                    {settlement ? <strong className="pricing-actual-charge">{t("creator.settlementAmount", { amount: formatPaymentAmount(settlement.amountFen, settlement.currency) })}</strong> : quoteHint}
                    {children}
                    {methods.length > 0 && (
                        <ul className="pricing-payment-brands" aria-label={t("creator.method")}>
                            {methods.map((method) => (
                                <li key={method.key} title={method.name}>
                                    <span className="sr-only">{method.name}</span>
                                    <PaymentBrandIcon providerId={method.providerId} icon={method.icon} compact />
                                </li>
                            ))}
                        </ul>
                    )}
                    <Link className="pricing-extra-credits" to={displayCurrency === "USD" ? "/pricing?purchase=credits&currency=USD" : "/pricing?purchase=credits"}>
                        {t("creator.packLink")}
                        <ChevronRight aria-hidden size={12} />
                    </Link>
                    {plan.id === "yingxue-creator-ultimate" && (
                        <Link className="pricing-extra-credits" to="/help#sales">
                            {t("creator.contactSales")}
                            <ChevronRight aria-hidden size={12} />
                        </Link>
                    )}
                </div>
            </div>
            <section className="pricing-benefits" aria-label={t("creator.coreBenefits")}>
                <h3>
                    <Gift aria-hidden size={15} />
                    {t("creator.coreBenefits")}
                </h3>
                <div className="pricing-benefit-box">
                    <strong>{t("creator.planDetails")}</strong>
                    <ul>
                        {benefits.map((benefit) => (
                            <li key={benefit}>
                                <Check aria-hidden size={14} />
                                {benefit}
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="pricing-plan-details">
                    <button type="button" className="pricing-expand-toggle" aria-expanded={benefitsExpanded} onClick={onToggleBenefits}>
                        <span>{benefitsExpanded ? "收起" : t("creator.pricingMoreBenefits")}</span>
                        {benefitsExpanded ? <ChevronUp aria-hidden size={15} /> : <ChevronDown aria-hidden size={15} />}
                    </button>

                    {benefitsExpanded && (
                        <div className="pricing-expanded-content">
                            <div className="pricing-expanded-group">
                                <strong>模型与创作工具权益</strong>
                                <ul>
                                    {COMMON_TOOL_BENEFITS.map((item) => (
                                        <li key={item}>
                                            <Check aria-hidden size={13} />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                    {tierExtras.map((item) => (
                                        <li key={item}>
                                            <Check aria-hidden size={13} />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                    {MECHANISM_BENEFITS.map((item) => (
                                        <li key={item}>
                                            <Check aria-hidden size={13} />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="pricing-expanded-group">
                                <strong className="pricing-exclusive-title">
                                    <Sparkles aria-hidden size={13} />
                                    独家功能（10 项全解锁）
                                </strong>
                                <div className="pricing-exclusive-grid">
                                    {EXCLUSIVE_FEATURES.map((feature) => (
                                        <span key={feature} className="pricing-exclusive-pill">
                                            {feature}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </section>
        </article>
    );
}
