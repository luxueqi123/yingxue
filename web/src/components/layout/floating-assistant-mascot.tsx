import { ArrowRight, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router";

import { authPageURL } from "@/lib/auth-entry";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";
import "./floating-assistant-mascot.css";

const MASCOT_BUBBLE_DISMISSED_KEY = "yingxue.floating-mascot.bubble-dismissed";

export function FloatingAssistantMascot() {
    const { pathname, search } = useLocation();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const hydrated = useUserStore((state) => state.hydrated);
    const brandName = useAppearanceStore((state) => state.appearance.brandName) || "映雪TV";
    const agentName = useAppearanceStore((state) => state.appearance.canvas?.agentName) || "小雪";
    const [popoverOpen, setPopoverOpen] = useState(false);
    const [bubbleDismissed, setBubbleDismissed] = useState(() => {
        try {
            return sessionStorage.getItem(MASCOT_BUBBLE_DISMISSED_KEY) === "1";
        } catch {
            return false;
        }
    });

    if (!hydrated || signedIn) return null;

    const isHome = pathname === "/" || pathname === "/home" || pathname === "/create";
    const placement = isHome ? "is-left" : "is-right";
    const loginHref = authPageURL("login", pathname + search);

    const dismissBubble = () => {
        setBubbleDismissed(true);
        try {
            sessionStorage.setItem(MASCOT_BUBBLE_DISMISSED_KEY, "1");
        } catch {
            /* ignore */
        }
    };

    return (
        <div className={`yingxue-floating-mascot ${placement}`} aria-label={`${agentName} 智能助手`}>
            {popoverOpen ? (
                <div className="yingxue-mascot-popover" role="dialog" aria-label={`${agentName} · 智能助手`}>
                    <div className="yingxue-mascot-popover-head">
                        <div className="yingxue-mascot-popover-title">
                            <img src="/brand/yingxue-mark-color-144.png" alt="" className="yingxue-mascot-avatar-sm" />
                            <div>
                                <strong>{agentName} · 智能助手</strong>
                                <span>{brandName} AI 影视创作搭档</span>
                            </div>
                        </div>
                        <button type="button" className="yingxue-mascot-icon-btn" aria-label="关闭助手浮层" onClick={() => setPopoverOpen(false)}>
                            <X size={15} />
                        </button>
                    </div>
                    <p className="yingxue-mascot-popover-copy">告诉我你的故事想法、分镜需求或商品参考图，登录后我可以帮你一键搭画布、写剧本、出分镜并批量成片。</p>
                    <div className="yingxue-mascot-tags">
                        <span>剧本拆集</span>
                        <span>智能分镜</span>
                        <span>3D 导演台</span>
                        <span>视频同款</span>
                    </div>
                    <div className="yingxue-mascot-popover-actions">
                        <Link to={loginHref} className="yingxue-mascot-cta" onClick={() => setPopoverOpen(false)}>
                            <span>注册 / 登录</span>
                            <ArrowRight size={15} aria-hidden />
                        </Link>
                        <Link to="/pricing" className="yingxue-mascot-secondary" onClick={() => setPopoverOpen(false)}>
                            查看积分与套餐
                        </Link>
                    </div>
                </div>
            ) : !bubbleDismissed ? (
                <div className="yingxue-mascot-bubble">
                    <button type="button" className="yingxue-mascot-bubble-hit" onClick={() => setPopoverOpen(true)}>
                        <span>嗨，我是{agentName}，登录后我来帮你把想法拍成片 →</span>
                    </button>
                    <button type="button" className="yingxue-mascot-bubble-close" aria-label="关闭欢迎气泡" onClick={dismissBubble}>
                        <X size={12} />
                    </button>
                </div>
            ) : null}

            <button type="button" className="yingxue-mascot-trigger" aria-expanded={popoverOpen} aria-haspopup="dialog" onClick={() => setPopoverOpen((open) => !open)}>
                <span className="yingxue-mascot-figure" aria-hidden>
                    <img src="/brand/yingxue-mark-color-144.png" fetchPriority="low" alt="" />
                    <span className="yingxue-mascot-sparkle">
                        <Sparkles size={11} />
                    </span>
                </span>
                <span className="yingxue-mascot-pill">{agentName} · 登录后对话</span>
            </button>
        </div>
    );
}
