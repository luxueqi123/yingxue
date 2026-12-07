import { lazy, Suspense, useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, CircleDollarSign, Code2, FileText, LifeBuoy, MessageCircle, ShieldCheck, BadgeCheck } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { CreatorCommunityCard } from "@/components/layout/creator-community-card";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import { useUserStore } from "@/stores/use-user-store";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));

const resources = [
    { title: "creator.tutorials", body: "creator.helpTutorialIntro", to: "/blog", icon: BookOpen, id: "tutorial", action: "creator.helpOpenTutorial" },
    { title: "creator.userAgreement", body: "creator.helpUsageRights", to: "/terms", icon: FileText },
    { title: "creator.dataPrivacy", body: "creator.helpAccountData", to: "/privacy", icon: ShieldCheck },
    { title: "creator.refundPolicy", body: "creator.helpRefund", to: "/legal/refund", icon: CircleDollarSign, id: "refund" },
    { title: "creator.acceptableUse", body: "creator.helpUsageRights", to: "/legal/acceptable-use", icon: BadgeCheck },
    { title: "creator.pricing", body: "creator.helpServicesPlans", to: "/pricing", icon: BookOpen },
    { title: "creator.mcpCommandTitle", body: "creator.mcpLead", to: "/mcp", icon: Code2 },
] as const;

const faqs = [
    ["creator.faqStart", "creator.aboutStepStoryBody", "creator.tutorials", "/blog/infinite-canvas-guide"],
    ["creator.faqCharacter", "creator.faqCharacterAnswer", "nav.tools.assets", "/assets"],
    ["creator.faqAssets", "creator.helpAssets", "nav.tools.assets", "/assets"],
    ["creator.faqCommercial", "creator.helpUsageRights", "creator.userAgreement", "/terms"],
    ["creator.faqTeams", "creator.helpTeam", "creator.teams", "/teams"],
    ["creator.faqCredits", "creator.aboutBillingFailed", "creator.refundPolicy", "/legal/refund"],
    ["creator.faqProviders", "creator.byokFetchStep", "creator.byok", "/api-keys"],
] as const;

export function GuideHelp() {
    const { t } = useTranslation();
    const feedbackEnabled = useUserFeedbackEnabled();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const { creatorMcpEnabled, customChannelsEnabled } = useUserStore((state) => state.features);
    const [contact, setContact] = useState<"support" | "sales" | null>(null);
    const showFeedback = feedbackEnabled && signedIn;

    return (
        <div className="guide-help">
            <header className="guide-help-hero">
                <LifeBuoy aria-hidden size={34} />
                <h1>{t("creator.helpTutorialTitle")}</h1>
                <span>{t("creator.helpTutorialIntro")}</span>
            </header>

            <nav className="guide-help-resources" aria-label={t("creator.helpCenter")}>
                {resources
                    .filter((resource) => creatorMcpEnabled || resource.to !== "/mcp")
                    .map((resource) => {
                        const { title, body, to, icon: Icon } = resource;
                        return (
                            <Link className="guide-help-card" key={to} to={to} id={"id" in resource ? resource.id : undefined}>
                                <span className="guide-help-icon">
                                    <Icon aria-hidden size={20} />
                                </span>
                                <h2>{t(title)}</h2>
                                <p>{t(body)}</p>
                                <span className="guide-help-card-action">
                                    {t("action" in resource ? resource.action : "creator.helpViewDetails")}
                                    <ArrowRight aria-hidden size={14} />
                                </span>
                            </Link>
                        );
                    })}
                {signedIn && (
                    <Link className="guide-help-card" to="/settings?section=profile">
                        <span className="guide-help-icon">
                            <ShieldCheck aria-hidden size={20} />
                        </span>
                        <h2>{t("shell.account.settings")}</h2>
                        <p>{t("creator.helpServicesAccount")}</p>
                        <span className="guide-help-card-action">
                            {t("creator.helpViewDetails")}
                            <ArrowRight aria-hidden size={14} />
                        </span>
                    </Link>
                )}
                <section className="guide-help-card" id="support">
                    <span id="contact" />
                    <span className="guide-help-icon">
                        <MessageCircle aria-hidden size={20} />
                    </span>
                    <h2>{t("creator.helpSupportAndFeedback")}</h2>
                    <p>{t("creator.helpSupport")}</p>
                    <div className="guide-help-card-action flex-wrap">
                        <a className="break-all" href={`mailto:${PRIVACY_CONTACT}`}>
                            {PRIVACY_CONTACT}
                        </a>
                        {showFeedback ? (
                            <button type="button" onClick={() => setContact("support")}>
                                {t("creator.sendFeedback")}
                            </button>
                        ) : (
                            <a href={`mailto:${PRIVACY_CONTACT}`}>
                                {t("creator.sendFeedback")}
                                <ArrowRight aria-hidden size={14} />
                            </a>
                        )}
                    </div>
                </section>
            </nav>

            <section className="guide-about-section guide-help-faq">
                <h2>{t("creator.helpWorkflowFaq")}</h2>
                <div className="guide-faq-list">
                    {faqs
                        .filter(([, , , to]) => customChannelsEnabled || to !== "/api-keys")
                        .map(([question, answer, label, to]) => (
                            <details key={question} name="guide-help-faq" open={question === "creator.faqStart"}>
                                <summary>
                                    {t(question)}
                                    <ChevronDown aria-hidden size={20} />
                                </summary>
                                <div className="space-y-2">
                                    <p>{t(answer)}</p>
                                    {question === "creator.faqStart" && <p>{t("creator.aboutStepEditBody")}</p>}
                                    <Link className="guide-inline-link" to={to}>
                                        {t(label)}
                                    </Link>
                                </div>
                            </details>
                        ))}
                </div>
            </section>

            <div className="guide-about-pairs">
                <section className="guide-about-card" id="rights">
                    <h2>{t("creator.accountRights")}</h2>
                    <p>{t("creator.helpAccountData")}</p>
                    <div className="guide-about-links">
                        <Link to="/settings?section=profile">{t("shell.account.settings")}</Link>
                        <Link to="/privacy">{t("creator.dataPrivacy")}</Link>
                    </div>
                </section>
                <section className="guide-about-card" id="benefits">
                    <h2>{t("creator.serviceBenefits")}</h2>
                    <p>
                        {t("creator.helpServicesProjects")} {t("creator.helpServicesPlans")}
                    </p>
                    <p>{t("creator.rate")}</p>
                    <div className="guide-about-links">
                        <Link to="/pricing">{t("creator.pricing")}</Link>
                        <Link to="/pricing?audience=team">{t("creator.teams")}</Link>
                    </div>
                </section>
                <section className="guide-about-card" id="sales">
                    <h2>{t("creator.contactSales")}</h2>
                    <p>{t("creator.helpSales")}</p>
                    <div className="guide-about-links">
                        <a className="break-all" href={`mailto:${PRIVACY_CONTACT}?subject=${encodeURIComponent(t("creator.contactSales"))}`}>
                            {PRIVACY_CONTACT}
                        </a>
                        {showFeedback && (
                            <button type="button" className="guide-about-action" onClick={() => setContact("sales")}>
                                {t("creator.contactSales")}
                            </button>
                        )}
                    </div>
                </section>
            </div>

            <section id="community" aria-label={t("creator.followCommunity")}>
                <CreatorCommunityCard />
            </section>
            <section className="guide-about-card guide-help-join" id="join">
                <h2>{t("creator.joinUs")}</h2>
                <Link className="guide-inline-link" to="/help#community">
                    {t("creator.helpJoinCommunity")}
                </Link>
            </section>

            {contact && (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={contact === "sales" ? t("creator.contactSales") : undefined} onClose={() => setContact(null)} />
                </Suspense>
            )}
        </div>
    );
}
