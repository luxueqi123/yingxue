import type { ReactNode } from "react";
import { ArrowUpRight, CheckCircle2, ChevronDown } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PublishedMediaModels } from "@/components/layout/published-media-models";
import { authPageURL } from "@/lib/auth-entry";
import { PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import { useUserStore } from "@/stores/use-user-store";
import pageMedia from "./reference-blog/page-media.json";

const history = [
    ["2026-08-23", "creator.aboutHistoryStart"],
    ["2026-08-25", "creator.aboutHistoryWorkbench"],
    ["2026-09-02", "creator.aboutHistoryWallet"],
    ["2026-09-12", "creator.aboutHistoryProduction"],
    ["2026-09-22", "creator.aboutHistoryShowcase"],
    ["2026-10-27", "creator.aboutHistoryReferrals"],
    ["2026-11-14", "creator.aboutHistoryAppearance"],
    ["2026-11-19", "creator.aboutHistorySubmissions"],
    ["2026-11-23", "creator.aboutHistorySync"],
    ["2026-12-01", "creator.aboutHistoryMigration"],
    ["2026-12-02", "creator.aboutHistoryTemplates"],
    ["2026-12-03", "creator.aboutHistoryToolbox"],
    ["2026-12-04", "creator.aboutHistoryPricing"],
    ["2026-12-05", "creator.aboutHistoryCommunity"],
    ["2026-12-07", "creator.aboutHistorySkills"],
] as const;

const steps = [
    ["creator.aboutStepStory", "creator.aboutStepStoryBody"],
    ["creator.aboutStepAgent", "creator.aboutStepAgentBody"],
    ["creator.aboutStepReview", "creator.aboutStepReviewBody"],
    ["creator.aboutStepEdit", "creator.aboutStepEditBody"],
] as const;

const features = [
    ["nav.tools.canvas", "creator.aboutCanvasBody"],
    ["creator.aboutFeatureManual", "creator.aboutFeatureManualBody"],
    ["creator.aboutFeatureAgent", "creator.aboutStepAgentBody"],
    ["creator.aboutFeatureMedia", "creator.aboutFeatureMediaBody"],
    ["creator.aboutFeatureConnect", "creator.aboutFeatureConnectBody"],
] as const;

function StoryPanel({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="guide-story-panel">
            <h2>{title}</h2>
            <div>{children}</div>
        </section>
    );
}

export function GuideAbout({ brand }: { brand: string }) {
    const { t } = useTranslation();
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
                    <video src={pageMedia.aboutVideo} aria-label={t("creator.aboutVideo")} autoPlay={!reducedMotion} muted loop={!reducedMotion} controls={Boolean(reducedMotion)} playsInline preload="metadata" />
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
                    {steps.map(([title, body], index) => (
                        <li className="guide-about-card" key={title}>
                            <span aria-hidden className="guide-about-step-number">
                                {String(index + 1).padStart(2, "0")}
                            </span>
                            <h3>{t(title)}</h3>
                            <p>{t(body)}</p>
                        </li>
                    ))}
                </ol>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutCapabilities")}</h2>
                <div className="guide-about-features">
                    {features.map(([title, body]) => (
                        <article className="guide-about-card guide-about-feature" key={title}>
                            <span className="guide-about-feature-indicator" aria-hidden />
                            <h3>{t(title)}</h3>
                            <p>{t(body)}</p>
                        </article>
                    ))}
                </div>
            </section>

            <section className="guide-about-section guide-about-models">
                <div className="guide-about-models-header">
                    <h2>{t("creator.aboutModels")}</h2>
                    <p>
                        {t("creator.aboutModelIntro")}
                        {byok && " " + t("creator.aboutModelByok")}
                    </p>
                </div>
                <PublishedMediaModels />
            </section>

            <section className="guide-about-section guide-about-billing">
                <h2>{t("creator.aboutBillingTitle")}</h2>
                <ul className="guide-about-pairs">
                    {billing.map((rule) => (
                        <li key={rule} className="guide-about-card guide-about-rule">
                            <CheckCircle2 aria-hidden size={18} />
                            <span>{rule}</span>
                        </li>
                    ))}
                </ul>
            </section>

            <section className="guide-about-section">
                <h2>{t("creator.aboutUpdates")}</h2>
                <p className="guide-about-lead">{t("creator.aboutHistoryIntro", { brand })}</p>
                <ol className="guide-about-history">
                    {history.map(([date, detail]) => (
                        <li key={date}>
                            <time dateTime={date}>{date}</time>
                            <span>{t(detail)}</span>
                        </li>
                    ))}
                </ol>
                <Link className="guide-about-link" to="/changelog">
                    {t("creator.changelogAll")}
                </Link>
            </section>

            <section id="editorial-policy" className="guide-about-section">
                <h2>{t("creator.aboutEditorial")}</h2>
                <div className="guide-about-policy">
                    <p>{t("creator.aboutEditorialWorkflow")}</p>
                    <p>
                        {t("creator.blogSource")}{" "}
                        <a className="guide-about-link" href="https://dramacanva.com/zh/about" rel="noreferrer">
                            {t("creator.aboutVideoSource")}
                        </a>
                    </p>
                    <p>
                        {t("creator.aboutEditorialCorrection")}{" "}
                        <a className="guide-about-link" href={`mailto:${PRIVACY_CONTACT}`}>
                            {PRIVACY_CONTACT}
                        </a>
                    </p>
                </div>
            </section>

            <section id="operator" className="guide-about-section">
                <h2>{t("creator.aboutContact")}</h2>
                <dl className="guide-about-pairs">
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutOperator")}</dt>
                        <dd>{brand}</dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutRepository")}</dt>
                        <dd>
                            <a className="guide-about-link" href="https://github.com/luxueqi123/yingxue/releases">
                                GitHub
                            </a>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.aboutEmail")}</dt>
                        <dd>
                            <a className="guide-about-link" href={`mailto:${PRIVACY_CONTACT}`}>
                                {PRIVACY_CONTACT}
                            </a>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.followCommunity")}</dt>
                        <dd>
                            <Link className="guide-about-link" to="/help#community">
                                {t("creator.communityQr", { brand })}
                            </Link>
                        </dd>
                    </div>
                    <div className="guide-about-card">
                        <dt>{t("creator.helpCenter")}</dt>
                        <dd className="guide-about-links">
                            <Link className="guide-about-link" to="/help#support">
                                {t("creator.contactSupport")}
                            </Link>
                            <Link className="guide-about-link" to="/pricing">
                                {t("creator.contactSales")}
                            </Link>
                        </dd>
                    </div>
                </dl>
            </section>

            <section className="guide-about-section guide-about-faq">
                <h2>{t("creator.aboutFaq")}</h2>
                <div className="guide-faq-list">
                    {faqs.map(([question, answer]) => (
                        <details key={question}>
                            <summary>
                                <span>{question}</span>
                                <ChevronDown aria-hidden size={18} />
                            </summary>
                            <p>{answer}</p>
                        </details>
                    ))}
                </div>
            </section>

            <footer id="start-creating" className="guide-about-footer">
                <div className="guide-about-footer-inner">
                    <h2 className="guide-about-footer-title">{t("creator.aboutLaunchHeading")}</h2>
                    <p>{t("creator.aboutLaunchAccess")}</p>
                    <div className="guide-about-actions">
                        <Link to={canvas} className="guide-about-action guide-about-action-primary">
                            {t("creator.openCanvas")}
                            <ArrowUpRight aria-hidden size={16} />
                        </Link>
                        <Link to="/skills" className="guide-about-action guide-about-action-secondary">
                            {t("creator.aboutLaunchSkills")}
                        </Link>
                    </div>
                </div>
            </footer>
        </article>
    );
}
