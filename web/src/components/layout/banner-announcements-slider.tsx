import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";

import { getActiveBanners } from "@/services/api/announcements";
import { bannerDestinationEnabled, commerceBannerFeed, commerceBannerRoute, formatCountdownLabel, slideKey, type SliderBanner } from "@/lib/announcements/commerce-banner-feed";
import { publicPlansQuery } from "@/pages/membership/catalog";
import "./commerce-announcements.css";
import { BannerAnnouncementLinkHint, BannerAnnouncementTitle, bannerAnnouncementBarStyle } from "@/components/layout/banner-announcement-content";
import { selectNavigationFeatures, useUserStore } from "@/stores/use-user-store";
import type { InterfaceMessageKey } from "@/lib/interface-locale";

const BANNER_AUTO_SLIDE_MS = 4000;
const BANNER_DISMISS_STORAGE_PREFIX = "yingce.banner-announcements.dismissed";

export function BannerAnnouncementsSlider() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const commerce = commerceBannerRoute(pathname);
    const reducedMotion = useReducedMotion();
    const userId = useUserStore((state) => state.user?.id);
    const features = useUserStore(selectNavigationFeatures);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [dismissed, setDismissed] = useState(false);
    const [hiddenState, setHiddenState] = useState<{ key: string; items: string[] }>();
    const [paused, setPaused] = useState(false);
    const [nowMs, setNowMs] = useState(() => Date.now());

    const { data } = useQuery({
        queryKey: ["active-banner-announcements"],
        queryFn: getActiveBanners,
        staleTime: 60_000,
        refetchInterval: 3 * 60_000,
    });

    const hasCatalogPromos = commerce && (!data || data.banners.length === 0);
    const pricingPage = /^\/(?:pricing|membership)\/?$/.test(pathname);
    const plans = useQuery({ ...publicPlansQuery, enabled: hasCatalogPromos && !pricingPage });
    const feed: SliderBanner[] = hasCatalogPromos ? commerceBannerFeed(plans.data?.plans ?? [], t, nowMs) : (data?.banners ?? []);
    const fingerprint = bannerFeedFingerprint(feed);
    const hiddenKey = bannerDismissalKey(userId) + ".items";
    const hidden = commerce ? (hiddenState?.key === hiddenKey ? hiddenState.items : hiddenSlideKeys(hiddenKey)) : [];
    const banners = feed.filter((item) => !hidden.includes(slideKey(item)) && bannerDestinationEnabled(item.link, window.location.origin, features));
    const activeSlide = banners[currentIndex % Math.max(banners.length, 1)];
    const hasLink = Boolean(activeSlide?.link);

    useEffect(() => {
        if (!activeSlide?.countdownTargetMs) return;
        const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
        return () => window.clearInterval(tick);
    }, [activeSlide?.countdownTargetMs]);

    useEffect(() => {
        if (banners.length <= 1 || (commerce && (paused || reducedMotion))) return;
        const timer = window.setInterval(() => {
            setCurrentIndex((prev) => (prev + 1) % banners.length);
        }, BANNER_AUTO_SLIDE_MS);
        return () => window.clearInterval(timer);
    }, [banners.length, commerce, paused, reducedMotion]);

    const handleClick = () => {
        const current = banners[currentIndex % Math.max(banners.length, 1)];
        if (!current?.link) return;
        if (/^https?:\/\//i.test(current.link)) {
            window.open(current.link, "_blank", "noopener,noreferrer");
            return;
        }
        navigate(current.link);
    };

    // banners 数量变化时把下标收拢到有效范围，避免残留越界值。
    useEffect(() => {
        if (banners.length > 0 && currentIndex >= banners.length) {
            setCurrentIndex(0);
        }
    }, [banners.length, currentIndex]);

    // 关闭状态按「用户 + 通知快照」记录：后台新增或重新编辑通知后快照变化，通知条会再次出现。
    useEffect(() => {
        setDismissed(fingerprint ? hasBannerDismissal(userId, fingerprint) : false);
    }, [fingerprint, userId]);

    const handleDismiss = () => {
        if (commerce && banners.length) {
            const items = [...new Set([...hidden, slideKey(banners[currentIndex % banners.length])])].slice(-100);
            try {
                localStorage.setItem(hiddenKey, JSON.stringify(items));
            } catch {
                /* Session state still applies. */
            }
            setHiddenState({ key: hiddenKey, items });
            return;
        }
        rememberBannerDismissal(userId, fingerprint);
        setDismissed(true);
    };

    if (!banners.length || dismissed) return null;
    const currentBanner = banners[currentIndex % banners.length];

    // 底色随每条通知的类型切换：加过渡让不同风格的条目轮播时平滑换色，与标题动画节奏一致。
    return (
        <div
            className={"relative flex min-h-10 w-full shrink-0 items-center justify-center px-4 py-2 text-white transition-colors duration-300 ease-out " + (commerce ? "commerce-banner" : "")}
            style={hasCatalogPromos ? undefined : bannerAnnouncementBarStyle(currentBanner.noticeType)}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
            }}
        >
            <button
                type="button"
                onClick={handleClick}
                disabled={!hasLink}
                className="commerce-banner-link group flex h-full w-full min-w-0 items-center justify-center px-8 transition-opacity enabled:hover:opacity-90 disabled:cursor-default"
                title={hasLink ? t("layoutExtrasUi.bannerViewDetails" as InterfaceMessageKey) : undefined}
            >
                <span className="flex min-w-0 items-center justify-center gap-2.5">
                    {/* 标题内容区：通过外层弹性居中对齐，不用固定高度控制 */}
                    <span className="relative flex min-w-0 items-center justify-center">
                        <AnimatePresence mode="wait">
                            <motion.span
                                key={currentBanner.id}
                                initial={reducedMotion ? { opacity: 0, y: 0 } : { opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={reducedMotion ? { opacity: 0, y: 0 } : { opacity: 0, y: -10 }}
                                transition={{ duration: commerce && reducedMotion ? 0 : 0.3, ease: "easeOut" }}
                                className="inline-flex min-w-0 items-center justify-center gap-2 truncate font-semibold tracking-wide drop-shadow-sm"
                            >
                                {currentBanner.tag ? <span className="commerce-banner-tag">{currentBanner.tag}</span> : null}
                                <span className="truncate">
                                    <BannerAnnouncementTitle runs={currentBanner.titleRuns} fallbackText={currentBanner.title} />
                                </span>
                                {currentBanner.countdownTargetMs ? <span className="commerce-banner-countdown">{formatCountdownLabel(currentBanner.countdownTargetMs, nowMs)}</span> : null}
                                {currentBanner.ctaLabel ? <span className="commerce-banner-cta">{currentBanner.ctaLabel}</span> : null}
                            </motion.span>
                        </AnimatePresence>
                    </span>
                    {hasLink && !currentBanner.ctaLabel ? <BannerAnnouncementLinkHint chevronClassName="size-3.5 transition-transform group-hover:translate-x-0.5" /> : null}
                </span>
            </button>
            {commerce && banners.length > 1 && (
                <div className="commerce-banner-pages" aria-label={t("creator.bannerPages")} role="group">
                    <button type="button" aria-label={t("creator.bannerPrev")} onClick={() => setCurrentIndex((i) => (i + banners.length - 1) % banners.length)}>
                        <ChevronLeft size={14} />
                    </button>
                    {banners.map((banner, i) => (
                        <button
                            type="button"
                            key={banner.id}
                            className="commerce-banner-dot"
                            aria-current={currentIndex % banners.length === i ? "true" : undefined}
                            aria-label={t("creator.bannerPage", { number: i + 1, title: banner.title })}
                            onClick={() => setCurrentIndex(i)}
                        />
                    ))}
                    <button type="button" aria-label={t("creator.bannerNext")} onClick={() => setCurrentIndex((i) => (i + 1) % banners.length)}>
                        <ChevronRight size={14} />
                    </button>
                </div>
            )}
            <button
                type="button"
                onClick={handleDismiss}
                aria-label={t("layoutExtrasUi.bannerDismiss" as InterfaceMessageKey)}
                title={t("layoutExtrasUi.close" as InterfaceMessageKey)}
                className="absolute right-3 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-white transition-colors hover:bg-white/20"
            >
                <X className="size-3.5" aria-hidden="true" />
            </button>
        </div>
    );
}

function bannerFeedFingerprint(banners: SliderBanner[]) {
    return banners
        .map((banner) => `${banner.id}:${banner.updatedAt}`)
        .sort()
        .join("|");
}

function hiddenSlideKeys(key: string): string[] {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : [];
    } catch {
        return [];
    }
}

function bannerDismissalKey(userId?: string) {
    return `${BANNER_DISMISS_STORAGE_PREFIX}.${userId || "anonymous"}`;
}

function hasBannerDismissal(userId: string | undefined, fingerprint: string) {
    try {
        return localStorage.getItem(bannerDismissalKey(userId)) === fingerprint;
    } catch {
        return false;
    }
}

function rememberBannerDismissal(userId: string | undefined, fingerprint: string) {
    try {
        localStorage.setItem(bannerDismissalKey(userId), fingerprint);
    } catch {
        // 浏览器禁用存储时仍允许关闭，本次组件生命周期内不会重复出现。
    }
}
