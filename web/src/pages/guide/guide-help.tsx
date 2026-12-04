import { lazy, Suspense, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { CreatorCommunityCard } from "@/components/layout/creator-community-card";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import { useUserStore } from "@/stores/use-user-store";
import blog from "./reference-blog/index.json";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

const FAQS = [
    ["creator.faqStart", "creator.navProjectsHint", "creator.tutorials", "/blog/infinite-canvas-guide"],
    ["creator.faqCharacter", "creator.faqCharacterAnswer", "nav.tools.assets", "/assets"],
    ["creator.faqAssets", "creator.navAssetsHint", "nav.tools.assets", "/assets"],
    ["creator.faqCommercial", "creator.userAgreement", "creator.userAgreement", "/terms"],
    ["creator.faqTeams", "creator.teams", "creator.teams", "/teams"],
    ["creator.faqCredits", "creator.refundPolicy", "creator.refundPolicy", "#refund"],
    ["creator.faqProviders", "creator.navModelsHint", "creator.byok", "/api-keys"],
] as const;

const canvasGuide = blog.articles.find((article) => article.slug === "infinite-canvas-guide");

export function GuideSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
    return (
        <section id={id} className="grid scroll-mt-6 gap-5 rounded-[var(--r-xl)] border border-border bg-surface p-6 md:grid-cols-[2fr_3fr] md:p-12">
            <h2 className="text-2xl font-semibold leading-tight md:text-[2.15rem]">{title}</h2>
            <div className="space-y-4 text-base leading-7">{children}</div>
        </section>
    );
}

export function GuideFaq() {
    const { t } = useTranslation();
    return (
        <div className="divide-y divide-border">
            {FAQS.map(([question, answer, label, to]) => (
                <details key={question} className="py-3 first:pt-0">
                    <summary className="cursor-pointer font-medium">{t(question)}</summary>
                    {answer !== label ? <p className="my-2">{t(answer)}</p> : null}
                    <Link className="font-medium underline underline-offset-4" to={to.startsWith("#") ? `/help${to}` : to}>
                        {t(label)}
                    </Link>
                </details>
            ))}
        </div>
    );
}

export function GuideHelp() {
    const { t } = useTranslation();
    const feedbackEnabled = useUserFeedbackEnabled();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const [contact, setContact] = useState<"support" | "sales" | null>(null);
    const link = "font-medium underline underline-offset-4";
    return (
        <div className="space-y-7 pb-8">
            <div className="guide-blog-intro">
                <h1 className="guide-title">{t("creator.helpCenter")}</h1>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
                <Link id="tutorial" to="/blog/infinite-canvas-guide" className="scroll-mt-6 rounded-2xl border border-border bg-surface p-6 hover:bg-surface-hover">
                    {canvasGuide && <img src={canvasGuide.cover} alt="" width={1600} height={900} className="mb-4 aspect-video w-full rounded-lg object-cover" loading="lazy" />}
                    <h2 className="font-semibold">{t("creator.tutorials")}</h2>
                </Link>
                <Link to="/pricing" className="rounded-2xl border border-border bg-surface p-6 hover:bg-surface-hover">
                    <h2 className="font-semibold">{t("creator.serviceBenefits")}</h2>
                    <p className="mt-3 text-muted-foreground">{t("creator.navPricingHint")}</p>
                </Link>
            </div>
            <GuideSection id="support" title={t("creator.contactSupport")}>
                <span id="contact" />
                <a className={`${link} break-all`} href={`mailto:${PRIVACY_CONTACT}`}>
                    {PRIVACY_CONTACT}
                </a>
                {feedbackEnabled && signedIn ? (
                    <button type="button" className="block rounded-lg border border-border px-4 py-2 hover:bg-surface-hover" onClick={() => setContact("support")}>
                        {t("creator.sendFeedback")}
                    </button>
                ) : null}
            </GuideSection>
            <GuideSection title={t("creator.aboutFaq")}>
                <GuideFaq />
            </GuideSection>
            <GuideSection id="rights" title={t("creator.accountRights")}>
                <div className="flex flex-wrap gap-4">
                    <Link className={link} to="/settings?section=profile">
                        {t("shell.account.settings")}
                    </Link>
                    <Link className={link} to="/privacy">
                        {t("creator.dataPrivacy")}
                    </Link>
                </div>
            </GuideSection>
            <GuideSection id="benefits" title={t("creator.serviceBenefits")}>
                <div className="flex flex-wrap gap-4">
                    <Link className={link} to="/pricing">
                        {t("creator.pricing")}
                    </Link>
                    <Link className={link} to="/membership">
                        {t("creator.joinMembership")}
                    </Link>
                </div>
            </GuideSection>
            <GuideSection id="refund" title={t("creator.refundPolicy")}>
                <div className="flex flex-wrap gap-4">
                    <Link className={link} to="/wallet">
                        {t("creator.billing")}
                    </Link>
                    <Link className={link} to="/help#support">
                        {t("creator.contactSupport")}
                    </Link>
                </div>
            </GuideSection>
            <GuideSection id="sales" title={t("creator.contactSales")}>
                <a className={`${link} break-all`} href={`mailto:${PRIVACY_CONTACT}?subject=${encodeURIComponent(t("creator.contactSales"))}`}>
                    {PRIVACY_CONTACT}
                </a>
                {feedbackEnabled && signedIn ? (
                    <button type="button" className="block rounded-lg border border-border px-4 py-2 hover:bg-surface-hover" onClick={() => setContact("sales")}>
                        {t("creator.contactSales")}
                    </button>
                ) : null}
            </GuideSection>
            <section id="community" className="scroll-mt-6">
                <span id="join" className="block scroll-mt-6" />
                <CreatorCommunityCard />
            </section>
            {contact ? (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={contact === "sales" ? t("creator.contactSales") : undefined} onClose={() => setContact(null)} />
                </Suspense>
            ) : null}
        </div>
    );
}
