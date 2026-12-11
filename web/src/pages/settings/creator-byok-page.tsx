import { lazy, Suspense, useState } from "react";
import { Link, Navigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { useUserStore } from "@/stores/use-user-store";
import SettingsPage from "./index";
import "./creator-byok-page.css";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

export default function CreatorByokPage() {
    const available = useUserStore((state) => state.features.customChannelsEnabled);
    if (!available) return <Navigate to="/settings?section=models" replace />;
    return <SettingsPage defaultSection="channels" standaloneChannels channelHelp={<ByokHelp />} />;
}

function ByokHelp() {
    const { t } = useTranslation();
    const feedback = useUserFeedbackEnabled();
    const [contact, setContact] = useState(false);
    const protocols = [
        ["OpenAI 兼容协议", "支持 OpenAI、OneAPI、NewAPI、中转站与自定义 Header"],
        ["Google Gemini 原生", "直连 Gemini 多模态图像与视频生成接口"],
        ["Anthropic Claude", "用于剧本拆集、分镜编写与画布智能编排"],
        ["自研 / 私有协议", "支持企业内网模型网关与自定义协议模板"],
    ] as const;
    return (
        <section className="creator-byok-help space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {protocols.map(([title, desc]) => (
                    <div key={title} className="rounded-xl border border-border bg-surface p-3.5">
                        <strong className="block text-sm font-semibold">{title}</strong>
                        <p className="mt-1 text-xs leading-5 text-foreground/65">{desc}</p>
                    </div>
                ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border/80 bg-surface-subtle px-4 py-3 text-sm">
                <p className="m-0">{t("creator.homeModelBilling")} · 0% 平台抽成，API 密钥仅用于请求转发，不记录明文日志。</p>
                <div className="flex flex-wrap items-center gap-3">
                    <Link to="/pricing?audience=home" className="font-medium underline underline-offset-4">
                        查看创作主场方案
                    </Link>
                    {feedback && (
                        <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-surface-hover" onClick={() => setContact(true)}>
                            {t("creator.channelRequest")}
                        </button>
                    )}
                </div>
            </div>
            {contact && (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={t("creator.channelRequest")} onClose={() => setContact(false)} />
                </Suspense>
            )}
        </section>
    );
}
