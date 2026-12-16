import type { BannerAnnouncement } from "@/services/api/announcements";
import type { MembershipPlan } from "@/services/api/membership";
import type { FeatureAvailability } from "@/stores/use-user-store";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { formatPaymentAmount } from "@/services/api/payments";
import { discountPercent } from "@/pages/membership/pricing-offers";

export type SliderBanner = Pick<BannerAnnouncement, "id" | "title" | "titleRuns" | "noticeType" | "link" | "updatedAt"> & {
    tag?: string;
    ctaLabel?: string;
    countdownTargetMs?: number;
};

const COMMERCE_BANNER_ROUTES = new Set(["", "/", "/home", "/create", "/video-templates", "/ai-video-templates", "/toolbox", "/workbench", "/pricing", "/membership", "/mcp", "/referral", "/blog", "/about", "/changelog"]);

export function commerceBannerRoute(path: string) {
    const normalized = path.replace(/\/$/, "") || "/";
    return COMMERCE_BANNER_ROUTES.has(normalized) || normalized.startsWith("/blog/") || normalized.startsWith("/video-templates/") || normalized.startsWith("/ai-video-templates/");
}

export function bannerDestinationEnabled(link: SliderBanner["link"], origin: string, features: Pick<FeatureAvailability, "creatorMcpEnabled" | "customChannelsEnabled">) {
    if (!link) return true;
    let url: URL;
    try {
        url = new URL(link, origin);
    } catch {
        return false;
    }
    if (url.origin !== origin) return true;
    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    if (path === "/mcp") return features.creatorMcpEnabled;
    if (path === "/api-keys") return features.customChannelsEnabled;
    return true;
}

/** 计算下一个年度节日节点（如 12 月 25 日圣诞 / 1 月 1 日元旦）的 UTC+8 时间戳。 */
export function nextAnnualEventTimestamp(month: number, day: number, nowMs = Date.now()) {
    const current = new Date(nowMs);
    let year = current.getFullYear();
    let target = new Date(year, month - 1, day, 0, 0, 0).getTime();
    if (target <= nowMs) {
        year += 1;
        target = new Date(year, month - 1, day, 0, 0, 0).getTime();
    }
    return target;
}

export function formatCountdownLabel(targetMs: number, nowMs = Date.now()) {
    const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
    const days = Math.floor(diff / 86400);
    const hours = Math.floor((diff % 86400) / 3600);
    const minutes = Math.floor((diff % 3600) / 60);
    const seconds = diff % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `距开始 ${days}天 ${pad(hours)}时 ${pad(minutes)}分 ${pad(seconds)}秒`;
}

export function commerceBannerFeed(plans: MembershipPlan[], t: (key: string, params?: Record<string, string | number>) => string, nowMs = Date.now()): SliderBanner[] {
    const annual = plans.find((p) => p.enabled && p.family !== "home" && p.annualProductId && p.annualAmountFen > 0);
    const entries: SliderBanner[] = [];

    if (annual) {
        const maxSavings = Math.max(discountPercent(annual, 12), ...plans.filter((p) => p.enabled && p.family !== "home" && p.annualAmountFen > 0).map((p) => discountPercent(p, 12)));
        const monthlyPrice = formatPaymentAmount(annual.monthlyAmountFen, annual.currency);
        const annualPrice = formatPaymentAmount(annual.annualAmountFen, annual.currency);
        const saveText = maxSavings > 0 ? `最高省 ${maxSavings}%` : "年付更划算";
        entries.push({
            id: "annual-membership",
            updatedAt: [annual.id, annual.version, annual.annualAmountFen, maxSavings].join("."),
            tag: "积分创作",
            title: `年付更划算，${saveText} · ${annual.name}：月付 ${monthlyPrice}；年付 ${annualPrice}`,
            ctaLabel: "查看积分优惠",
            link: "/pricing?audience=personal&months=12",
        });
    } else {
        entries.push({
            id: "annual-membership-fallback",
            updatedAt: "1",
            tag: "积分创作",
            title: "年付更划算，最高省 50% · 积分全模型通用，失败自动退回",
            ctaLabel: "查看积分优惠",
            link: "/pricing?audience=personal&months=12",
        });
    }

    entries.push({
        id: "holiday-christmas-promo",
        updatedAt: "2026.12",
        tag: "圣诞季 · 创作好礼",
        title: "圣诞 7.5 折 · 限时积分与会员创作礼遇即将开启",
        ctaLabel: "查看活动",
        countdownTargetMs: nextAnnualEventTimestamp(12, 25, nowMs),
        link: "/pricing",
    });

    entries.push({
        id: "holiday-newyear-promo",
        updatedAt: "2027.01",
        tag: "新年快乐 · 开年创作",
        title: "新年 8 折 · 开年短剧与影视创作加速套餐",
        ctaLabel: "查看活动",
        countdownTargetMs: nextAnnualEventTimestamp(1, 1, nowMs),
        link: "/pricing",
    });

    entries.push({
        id: "mcp-agent-connect",
        updatedAt: "1",
        tag: "MCP / API",
        title: "让 AI Agent 帮你做片 · Claude Code、Codex、Cursor 均可一键接入",
        ctaLabel: "简介 ›",
        link: "/mcp",
    });

    entries.push({
        id: "world-engine",
        updatedAt: "1",
        tag: "世界引擎",
        title: t("creator.bannerWorld") || "在 3D 场景里预览镜头与布光，自由调度机位",
        ctaLabel: "简介 ›",
        link: canvasToolLaunchPath("world"),
    });

    return entries;
}

export const slideKey = (banner: SliderBanner) => banner.id + ":" + banner.updatedAt;
