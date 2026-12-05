import type { ReactNode } from "react";
import { ArrowRight, BookOpen, CheckCircle2, ChevronDown, Clapperboard, Code2, Film, Layers3, Sparkles } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { AppChangelogButton } from "@/components/layout/app-changelog-modal";
import { PublishedMediaModels } from "@/components/layout/published-media-models";
import { authPageURL } from "@/lib/auth-entry";
import { legalCopy, PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { useUserStore } from "@/stores/use-user-store";
import pageMedia from "./reference-blog/page-media.json";

const history = [
    ["2026-11-23", "creator.aboutHistorySync"],
    ["2026-12-01", "creator.aboutHistoryUpstream"],
    ["2026-12-02", "creator.aboutHistoryTemplates"],
    ["2026-12-03", "creator.aboutHistoryToolbox"],
    ["2026-12-04", "creator.aboutHistoryPricing"],
    ["2026-12-05", "creator.aboutHistoryCommunity"],
] as const;

const steps = [
    ["creator.aboutStepStory", "creator.aboutStepStoryBody", "nav.tools.projects", "/projects"],
    ["creator.aboutStepAgent", "creator.aboutStepAgentBody", "creator.newProject", "/canvas?mode=new"],
    ["creator.aboutStepReview", "creator.aboutStepReviewBody", "nav.tools.assets", "/assets"],
    ["creator.aboutStepEdit", "creator.aboutStepEditBody", "creator.tutorials", "/blog/infinite-canvas-guide"],
] as const;

const features = [
    { title: "nav.tools.canvas", body: "creator.aboutCanvasBody", to: "/canvas", icon: Layers3 },
    { title: "creator.aboutFeatureManual", body: "creator.aboutFeatureManualBody", to: "/projects", icon: Clapperboard },
    { title: "creator.aboutFeatureAgent", body: "creator.aboutStepAgentBody", to: "/canvas?mode=new", icon: Sparkles },
    { title: "creator.aboutFeatureMedia", body: "creator.aboutFeatureMediaBody", to: "/toolbox", icon: Film },
    { title: "creator.aboutFeatureConnect", body: "creator.aboutFeatureConnectBody", to: "/mcp", icon: Code2 },
] as const;

function StoryPanel({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="guide-story-panel">
            <h2>{title}</h2>
            <div className="space-y-4">{children}</div>
        </section>
    );
}

export function GuideAbout({ brand }: { brand: string }) {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const userId = useUserStore((state) => state.user?.id);
    const byok = useUserStore((state) => state.features.customChannelsEnabled);
    const reducedMotion = useReducedMotion();
    const canvas = userId ? "/canvas?mode=new" : authPageURL("login", "/canvas?mode=new");
    const billing = [t("creator.aboutBillingEditing"), t("creator.aboutBillingQuote"), t("creator.aboutBillingFailed"), byok ? t("creator.homeModelBilling") : t("creator.rate")];
    const faqs = [
        [t("creator.aboutFaqWhat", { brand }), t("creator.aboutLead", { brand })],
        [t("creator.aboutFaqFree"), t("creator.aboutBillingEditing")],
        [t("creator.aboutFaqEdit"), t("creator.aboutFeatureManualBody")],
        [t("creator.aboutFaqAgent"), t("creator.aboutStepAgentBody")],
        [t("creator.aboutFaqCharge"), t("creator.aboutBillingQuote") + " " + t("creator.aboutBillingFailed")],
        [t("creator.aboutFaqMcp"), t("creator.aboutFaqMcpAnswer")],
    ];

    return (
        <article className="guide-about">
            <header className="guide-about-hero">
                <span className="guide-about-label">{t("creator.aboutUs")}</span>
                <h1>
                    <span>{t("creator.aboutBrandLine", { brand })}</span>
                    <span>{t("creator.aboutProductLine")}</span>
                </h1>
                <p>{t("creator.aboutLead", { brand })}</p>
                <figure className="guide-about-intro-video">
                    <video src={pageMedia.aboutVideo} aria-label={t("creator.aboutVideo")} autoPlay={!reducedMotion} muted loop={!reducedMotion} controls playsInline preload="metadata" />
                    <figcaption>
                        <a href="https://dramacanva.com/zh/about" rel="noreferrer">
                            {t("creator.aboutVideoSource")}
                        </a>
                    </figcaption>
                </figure>
            </header>

            <StoryPanel title={t("creator.aboutWhy", { brand })}>
                <p>{t("creator.aboutStoryProblem")}</p>
                <p>{t("creator.aboutStoryMethod", { brand })}</p>
                <p>{t("creator.aboutStoryOutcome")}</p>
            </StoryPanel>
            <StoryPanel title={t("creator.aboutCanvas")}>
                <p>{t("creator.aboutCanvasBody")}</p>
                <p>{t("creator.aboutCanvasRevisions")}</p>
                <p>{t("creator.aboutStepAgentBody")}</p>
            </StoryPanel>

            <section className="guide-about-section">
                <h2>{t("creator.aboutWorkflow")}</h2>
                <ol className="guide-about-steps">
                    {steps.map(([title, body, label, to], index) => (
                        <li className="guide-about-card" key={title}>
                            <span aria-hidden className="guide-about-step-number">
                                {String(index + 1).padStart(2, "0")}
                            </span>
                            <h3>{t(title)}</h3>
                            <p>{t(body)}</p>
                            <Link className="guide-inline-link" to={to === "/canvas?mode=new" ? canvas : to}>
                                {t(label)}
                            </Link>
                        </li>
                    ))}
                </ol>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutCapabilities")}</h2>
                <div className="guide-about-features">
                    {features.map(({ title, body, to, icon: Icon }) => (
                        <Link className="guide-about-card guide-about-feature" key={title} to={to === "/canvas?mode=new" ? canvas : to}>
                            <Icon aria-hidden size={21} className="text-primary" />
                            <h3>{t(title)}</h3>
                            <p>{t(body)}</p>
                        </Link>
                    ))}
                </div>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutModels")}</h2>
                <p className="guide-about-lead">{t(byok ? "creator.aboutFeatureConnectBody" : "creator.aboutFeatureMediaBody")}</p>
                <PublishedMediaModels />
                <div className="guide-about-links">
                    <Link to="/pricing">{t("creator.pricing")}</Link>
                    {byok && <Link to="/api-keys">{t("creator.byok")}</Link>}
                </div>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutBillingTitle")}</h2>
                <ul className="guide-about-pairs">
                    {billing.map((rule) => (
                        <li key={rule} className="guide-about-card guide-about-rule">
                            <CheckCircle2 aria-hidden size={18} className="shrink-0 text-primary" />
                            <span>{rule}</span>
                        </li>
                    ))}
                </ul>
                <Link className="guide-inline-link" to="/pricing">
                    {t("creator.rate")} · {t("creator.pricing")}
                </Link>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutUpdates")}</h2>
                <p className="guide-about-lead">{t("creator.aboutStoryOutcome")}</p>
                <ol className="guide-about-history">
                    {history.map(([date, detail]) => (
                        <li key={date}>
                            <time dateTime={date}>{date}</time>
                            <span>{t(detail)}</span>
                        </li>
                    ))}
                </ol>
                <AppChangelogButton showLabel className="guide-about-action" />
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutEditorial")}</h2>
                <p>{t("creator.aboutEditorialWorkflow")}</p>
                <p>{t("creator.blogSource")}</p>
                <p>{t("creator.aboutEditorialCorrection")}</p>
                <div className="guide-about-links">
                    <Link to="/blog">{t("creator.blog")}</Link>
                    <Link to="/help#support">{t("creator.contactSupport")}</Link>
                </div>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutContact")}</h2>
                <dl className="guide-about-pairs">
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutOperator")}</dt>
                        <dd>{brand}</dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutRepository")}</dt>
                        <dd>
                            <a className="guide-inline-link" href="https://github.com/luxueqi123/yingxue/releases">
                                GitHub
                            </a>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutEmail")}</dt>
                        <dd>
                            <a className="guide-inline-link break-all" href={`mailto:${PRIVACY_CONTACT}`}>
                                {PRIVACY_CONTACT}
                            </a>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.followCommunity")}</dt>
                        <dd>
                            <Link className="guide-inline-link" to="/help#community">
                                {t("creator.communityQr", { brand })}
                            </Link>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.helpCenter")}</dt>
                        <dd className="guide-about-links">
                            <Link to="/help#support">{t("creator.contactSupport")}</Link>
                            <Link to="/help#sales">{t("creator.contactSales")}</Link>
                        </dd>
                    </div>
                </dl>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutFaq")}</h2>
                <div className="guide-faq-list">
                    {faqs.map(([question, answer]) => (
                        <details key={question}>
                            <summary>
                                {question}
                                <ChevronDown aria-hidden size={16} />
                            </summary>
                            <p>{answer}</p>
                        </details>
                    ))}
                </div>
                <div className="guide-about-links">
                    <Link to="/privacy">{legalCopy[locale].privacy}</Link>
                    <Link to="/terms">{legalCopy[locale].terms}</Link>
                </div>
            </section>

            <footer className="guide-about-footer">
                <h2>{t("creator.aboutLaunchHeading")}</h2>
                <div>
                    <Link to={canvas} className="guide-about-action guide-about-action-primary">
                        {t("creator.newProject")}
                        <ArrowRight aria-hidden size={16} />
                    </Link>
                    <Link to="/skills" className="guide-about-action">
                        <BookOpen aria-hidden size={16} />
                        {t("creator.skillLibrary")}
                    </Link>
                </div>
            </footer>
        </article>
    );
}
