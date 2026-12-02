import type { BannerAnnouncement } from "@/services/api/announcements";
import type { MembershipPlan } from "@/services/api/membership";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { formatPaymentAmount } from "@/services/api/payments";
import { discountPercent } from "@/pages/membership/pricing-offers";

export type SliderBanner = Pick<BannerAnnouncement, "id" | "title" | "titleRuns" | "noticeType" | "link" | "updatedAt">;

export function commerceBannerRoute(path: string) {
    return ["/video-templates", "/pricing", "/membership"].includes(path.replace(/\/$/, ""));
}

export function commerceBannerFeed(plans: MembershipPlan[], t: (key: string, params?: Record<string, string | number>) => string): SliderBanner[] {
    const annual = plans.find((p) => p.enabled && p.family !== "home" && p.annualProductId && p.annualAmountFen > 0);
    const entries: SliderBanner[] = [];
    if (annual) {
        const savings = discountPercent(annual, 12);
        const price = formatPaymentAmount(annual.annualAmountFen, annual.currency);
        const title = t("creator.bannerAnnual", { name: annual.name, price }) + (savings ? " · " + t("creator.savePercent", { percent: savings }) : "");
        entries.push({ id: "annual-membership", updatedAt: [annual.id, annual.version, annual.annualAmountFen, savings].join("."), title, link: "/pricing?audience=personal&months=12" });
    }
    entries.push({ id: "world-engine", updatedAt: "1", title: t("creator.bannerWorld"), link: canvasToolLaunchPath("world") });
    return entries;
}

export const slideKey = (banner: SliderBanner) => banner.id + ":" + banner.updatedAt;
