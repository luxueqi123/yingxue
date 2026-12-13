import { ChevronLeft, ChevronRight, MoveHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMediaInView } from "@/components/production/use-media-in-view";

import { formatCountdownLabel, nextAnnualEventTimestamp } from "@/lib/announcements/commerce-banner-feed";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import "./creator-showcase-strip.css";

type PromoSlide = {
    id: string;
    eyebrow: string;
    title: string;
    subtitle: string;
    to: string;
    cover: string;
    countdownMonth?: number;
    countdownDay?: number;
};

type ToolShowcaseCard = {
    id: string;
    title: string;
    subtitle: string;
    to: string;
    cover: string;
    beforeCover?: string;
    dark?: boolean;
};

const PROMO_SLIDES: PromoSlide[] = [
    {
        id: "mcp-agent",
        eyebrow: "MCP / API",
        title: "让 AI Agent 帮你做片",
        subtitle: "Claude Code、Codex、Cursor 都能用",
        to: "/mcp",
        cover: "/showcase/home-motion/v1/ranking-01-poster.jpg",
    },
    {
        id: "world-engine",
        eyebrow: "世界引擎",
        title: "在 3D 场景里预览镜头",
        subtitle: "自由调度机位、景别与电影光影",
        to: canvasToolLaunchPath("world"),
        cover: "/showcase/tool-motion/v2/director.webp",
    },
    {
        id: "christmas-promo",
        eyebrow: "圣诞 7.5 折",
        title: "圣诞季 · 创作好礼",
        subtitle: "年付会员与积分创作礼遇即将开启",
        to: "/pricing",
        cover: "/showcase/home-motion/v1/site-launch-book-film-poster.jpg",
        countdownMonth: 12,
        countdownDay: 25,
    },
    {
        id: "newyear-promo",
        eyebrow: "新年 8 折",
        title: "新年快乐 · 开年创作",
        subtitle: "短剧与 AI 影视创作加速方案",
        to: "/pricing",
        cover: "/showcase/home-motion/v1/challenge-paper-bird-poster-4k.jpg",
        countdownMonth: 1,
        countdownDay: 1,
    },
];

const TOOL_CARDS: ToolShowcaseCard[] = [
    {
        id: "short-drama",
        title: "短剧创作",
        subtitle: "从剧本到成片",
        to: "/projects",
        cover: "/showcase/home-motion/v1/ranking-02-poster.jpg",
        dark: true,
    },
    {
        id: "world-engine-card",
        title: "世界引擎",
        subtitle: "在 3D 场景里预览镜头",
        to: canvasToolLaunchPath("world"),
        cover: "/showcase/tool-motion/v2/director.webp",
        beforeCover: "/showcase/tool-motion/v1/director.webp",
    },
    {
        id: "ecommerce-gen",
        title: "商品生成",
        subtitle: "白底图变场景图",
        to: "/ecommerce",
        cover: "/showcase/entry/hq-v2/haier.webp",
        beforeCover: "/showcase/entry/web-v1/haier.webp",
    },
    {
        id: "ai-video-templates",
        title: "AI 视频模板",
        subtitle: "一张照片跟上热门",
        to: "/video-templates",
        cover: "/showcase/home-motion/v1/ranking-03-poster.jpg",
        dark: true,
    },
    {
        id: "frame-analysis",
        title: "逐帧拉片",
        subtitle: "拆解景别与节奏",
        to: "/toolbox?group=drama&category=storyboard",
        cover: "/showcase/tool-motion/v2/storyboard.webp",
        beforeCover: "/showcase/tool-motion/v1/storyboard.webp",
    },
    {
        id: "clip-reshoot",
        title: "片段重拍",
        subtitle: "只改指定的一段",
        to: "/toolbox?group=drama&kind=video",
        cover: "/showcase/beauty.webp",
        beforeCover: "/showcase/beauty-soft.webp",
    },
    {
        id: "motion-capture",
        title: "深度动作捕捉",
        subtitle: "复刻动作与节奏",
        to: "/video-templates",
        cover: "/showcase/tool-motion/v2/character.webp",
        beforeCover: "/showcase/tool-motion/v1/character.webp",
    },
    {
        id: "layer-split",
        title: "图层拆分",
        subtitle: "主体背景分开放",
        to: "/toolbox?group=drama&category=enhancement",
        cover: "/showcase/entry/hq-v2/showcase-1.webp",
        beforeCover: "/showcase/entry/hq-v2/showcase-2.webp",
    },
    {
        id: "script-studio",
        title: "剧本拆集",
        subtitle: "故事大纲自动分镜",
        to: "/toolbox?group=drama&category=drama-character",
        cover: "/showcase/tool-motion/v2/script.webp",
        dark: true,
    },
    {
        id: "scene-design",
        title: "电影场景库",
        subtitle: "统一美术与布光",
        to: "/toolbox?group=drama&category=drama-scene",
        cover: "/showcase/city.webp",
    },
    {
        id: "commercial-ad",
        title: "商业广告大片",
        subtitle: "汽车美妆高质感成片",
        to: "/toolbox?group=ecommerce",
        cover: "/showcase/car.webp",
        dark: true,
    },
    {
        id: "content-toolbox",
        title: "内容工具箱",
        subtitle: "百款创作工具免登录试用",
        to: "/toolbox",
        cover: "/showcase/cosmos.webp",
    },
];

function CompareMedia({ cover, beforeCover }: { cover: string; beforeCover?: string }) {
    const [ratio, setRatio] = useState(50);
    const [observe, visible] = useMediaInView();
    if (!beforeCover) {
        return (
            <span ref={observe} className="home-strip-thumb">
                {visible && <img src={cover} alt="" decoding="async" />}
            </span>
        );
    }
    return (
        <span
            ref={observe}
            className="home-strip-thumb is-compare"
            onPointerMove={(event) => {
                if (event.buttons === 1 || event.pointerType === "mouse") {
                    const rect = event.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) {
                        const pct = Math.min(88, Math.max(12, ((event.clientX - rect.left) / rect.width) * 100));
                        setRatio(Math.round(pct));
                    }
                }
            }}
        >
            {visible && <img src={cover} alt="" decoding="async" className="home-strip-compare-after" />}
            <span className="home-strip-compare-before" style={{ clipPath: `inset(0 ${100 - ratio}% 0 0)` }}>
                {visible && <img src={beforeCover} alt="" decoding="async" />}
            </span>
            <span className="home-strip-compare-divider" style={{ left: `${ratio}%` }} aria-hidden>
                <span className="home-strip-compare-handle">
                    <MoveHorizontal size={11} />
                </span>
            </span>
        </span>
    );
}

export function CreatorShowcaseStrip() {
    const [observePromo, promoVisible] = useMediaInView();
    const [slideIndex, setSlideIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [edges, setEdges] = useState({ left: false, right: true });
    const railRef = useRef<HTMLDivElement>(null);

    const activeSlide = PROMO_SLIDES[slideIndex % PROMO_SLIDES.length];
    const hasCountdown = Boolean(activeSlide.countdownMonth && activeSlide.countdownDay);

    useEffect(() => {
        if (paused || !promoVisible) return;
        const timer = window.setInterval(() => {
            setSlideIndex((value) => (value + 1) % PROMO_SLIDES.length);
        }, 4800);
        return () => window.clearInterval(timer);
    }, [paused, promoVisible]);

    useEffect(() => {
        if (!hasCountdown) return;
        const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
        return () => window.clearInterval(tick);
    }, [hasCountdown]);

    useEffect(() => {
        const rail = railRef.current;
        if (!rail) return;
        const updateEdges = () => {
            const { scrollLeft, clientWidth, scrollWidth } = rail;
            const left = scrollLeft > 4;
            const right = scrollLeft + clientWidth < scrollWidth - 4;
            setEdges((previous) => (previous.left === left && previous.right === right ? previous : { left, right }));
        };
        // ResizeObserver delivers the first measurement after layout.
        const observer = new ResizeObserver(updateEdges);
        observer.observe(rail);
        for (const card of rail.children) observer.observe(card);
        rail.addEventListener("scroll", updateEdges, { passive: true });
        return () => {
            observer.disconnect();
            rail.removeEventListener("scroll", updateEdges);
        };
    }, []);

    const scrollRail = (direction: number) => {
        const rail = railRef.current;
        if (!rail) return;
        rail.scrollBy({
            left: direction * Math.max(260, rail.clientWidth * 0.72),
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
    };

    return (
        <section className="home-creator-strip" aria-label="精选活动与新功能">
            <div ref={observePromo} className="home-strip-promo" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
                <Link to={activeSlide.to} className="home-strip-promo-card">
                    {promoVisible && <img src={activeSlide.cover} alt="" decoding="async" className="home-strip-promo-bg" />}
                    <span className="home-strip-promo-scrim" aria-hidden />
                    <span className="home-strip-promo-eyebrow">{activeSlide.eyebrow}</span>
                    <div className="home-strip-promo-copy">
                        <strong>{activeSlide.title}</strong>
                        <span>{activeSlide.subtitle}</span>
                        {activeSlide.countdownMonth && activeSlide.countdownDay ? <em className="home-strip-promo-countdown">{formatCountdownLabel(nextAnnualEventTimestamp(activeSlide.countdownMonth, activeSlide.countdownDay, nowMs), nowMs)}</em> : null}
                    </div>
                </Link>
                <div className="home-strip-promo-dots" role="group" aria-label="精选活动轮播指示器">
                    {PROMO_SLIDES.map((slide, idx) => (
                        <button key={slide.id} type="button" aria-label={slide.title} aria-pressed={idx === slideIndex} className={idx === slideIndex ? "is-active" : ""} onClick={() => setSlideIndex(idx)} />
                    ))}
                </div>
            </div>

            <div className="home-strip-tools-wrap">
                <div ref={railRef} className="home-strip-tools-rail" aria-label="创作工具快捷橱窗">
                    {TOOL_CARDS.map((card) => (
                        <Link key={card.id} to={card.to} className={`home-strip-tool-card${card.dark ? " is-dark" : ""}`}>
                            <CompareMedia cover={card.cover} beforeCover={card.beforeCover} />
                            <span className="home-strip-tool-copy">
                                <strong>{card.title}</strong>
                                <small>{card.subtitle}</small>
                            </span>
                        </Link>
                    ))}
                </div>
                {edges.left && (
                    <button type="button" className="home-strip-rail-btn is-prev" aria-label="向左翻页工具橱窗" onClick={() => scrollRail(-1)}>
                        <ChevronLeft size={16} />
                    </button>
                )}
                {edges.right && (
                    <button type="button" className="home-strip-rail-btn is-next" aria-label="向右翻页工具橱窗" onClick={() => scrollRail(1)}>
                        <ChevronRight size={16} />
                    </button>
                )}
            </div>
        </section>
    );
}
