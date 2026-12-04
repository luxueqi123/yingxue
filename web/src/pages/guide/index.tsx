import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import { AppChangelogButton } from "@/components/layout/app-changelog-modal";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { authPageURL } from "@/lib/auth-entry";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { useUserStore } from "@/stores/use-user-store";
import { legalCopy, PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import { GuideHelp, GuideSection } from "./guide-help";
import { guideCopy } from "./content";
import { ReferenceBlog, referenceArticleTitle } from "./reference-blog";
import "./guide.css";

const existingGuides = [
    { slug: "video-remix", links: [["creator.templates", "/video-templates"]] },
    {
        slug: "stage-a-shot",
        links: [
            ["creator.director", canvasToolLaunchPath("director")],
            ["creator.world", canvasToolLaunchPath("world")],
        ],
    },
    { slug: "team-seats", links: [["creator.pricing", "/pricing?audience=team"]] },
] as const;

function GuideAbout({ brand }: { brand: string }) {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const link = "font-medium underline underline-offset-4";
    return (
        <div className="space-y-12 pb-8 md:space-y-20">
            <div className="guide-blog-intro">
                <h1 className="guide-title">{t("creator.aboutTitle", { brand })}</h1>
            </div>
            <GuideSection title={t("creator.aboutWhy", { brand })}>
                <p>{guideCopy[locale].intro}</p>
                <p>
                    {t("creator.navProjectsHint")} {t("creator.navAssetsHint")}
                </p>
            </GuideSection>
            <GuideSection title={t("creator.aboutCanvas")}>
                <p>{t("creator.aboutCanvasBody")}</p>
                <Link className={link} to="/canvas">
                    {t("nav.tools.canvas")}
                </Link>
            </GuideSection>
            <GuideSection title={t("creator.aboutWorkflow")}>
                <ol className="list-decimal space-y-3 pl-5">
                    <li>
                        <Link className={link} to="/projects">
                            {t("nav.tools.projects")}
                        </Link>
                    </li>
                    <li>
                        <Link className={link} to={signedIn ? "/canvas?mode=new" : authPageURL("login", "/canvas?mode=new")}>
                            {t("creator.newProject")}
                        </Link>
                    </li>
                    <li>
                        <Link className={link} to="/assets">
                            {t("nav.tools.assets")}
                        </Link>
                    </li>
                    <li>
                        <Link className={link} to="/blog/infinite-canvas-guide">
                            {t("creator.tutorials")}
                        </Link>
                    </li>
                </ol>
            </GuideSection>
            <GuideSection title={t("creator.aboutCapabilities")}>
                <div className="grid gap-4 sm:grid-cols-2">
                    {(
                        [
                            ["nav.tools.canvas", "/canvas", "creator.navCanvasHint"],
                            ["creator.templates", "/video-templates", "creator.navTemplatesHint"],
                            ["creator.toolbox", "/toolbox", "creator.navToolboxHint"],
                            ["MCP / API", "/mcp", "creator.navMcpHint"],
                        ] as const
                    ).map(([label, to, hint]) => (
                        <Link key={to} to={to} className="rounded-lg border border-border p-4 hover:bg-surface-hover">
                            <strong>{label === "MCP / API" ? label : t(label)}</strong>
                            <p className="text-sm text-muted-foreground">{t(hint)}</p>
                        </Link>
                    ))}
                </div>
            </GuideSection>
            <GuideSection title={t("creator.aboutModels")}>
                <Link className={link} to="/settings?section=channels">
                    {t("creator.byok")}
                </Link>
            </GuideSection>
            <GuideSection title={t("creator.pricing")}>
                <Link className={link} to="/pricing">
                    {t("creator.navPricingHint")}
                </Link>
            </GuideSection>
            <GuideSection title={t("creator.aboutUpdates")}>
                <AppChangelogButton showLabel className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 hover:bg-surface-hover" />
            </GuideSection>
            <GuideSection title={t("creator.aboutEditorial")}>
                <p>{t("creator.blogSource")}</p>
                <Link className={link} to="/blog">
                    {t("creator.blog")}
                </Link>
            </GuideSection>
            <GuideSection title={t("creator.aboutContact")}>
                <a className={`${link} break-all`} href={`mailto:${PRIVACY_CONTACT}`}>
                    {PRIVACY_CONTACT}
                </a>
                <div className="flex flex-wrap gap-4">
                    <Link className={link} to="/help#support">
                        {t("creator.contactSupport")}
                    </Link>
                    <Link className={link} to="/pricing">
                        {t("creator.contactSales")}
                    </Link>
                </div>
            </GuideSection>
            <GuideSection title={t("creator.aboutFaq")}>
                <Link className={link} to="/help">
                    {t("creator.tutorials")}
                </Link>
                <div className="flex flex-wrap gap-4">
                    <Link className={link} to="/privacy">
                        {legalCopy[locale].privacy}
                    </Link>
                    <Link className={link} to="/terms">
                        {legalCopy[locale].terms}
                    </Link>
                </div>
            </GuideSection>
        </div>
    );
}

export default function GuidePage() {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const { pathname, hash } = useLocation();
    const { slug } = useParams();
    const brand = useAppearanceStore((s) => s.appearance.brandName);
    const legacy = existingGuides.findIndex((article) => article.slug === slug);
    const legacyCopy = guideCopy[locale].guides[legacy];
    const importedTitle = referenceArticleTitle(slug);
    const section = pathname === "/about" ? "about" : pathname === "/help" ? "help" : "blog";
    const title = legacyCopy?.[0] || importedTitle || t(section === "blog" ? "creator.blog" : section === "about" ? "creator.aboutUs" : "creator.helpCenter");

    useEffect(() => {
        const previous = document.title;
        document.title = `${title} · ${brand}`;
        return () => {
            document.title = previous;
        };
    }, [brand, title]);

    useEffect(() => {
        if (hash && !importedTitle) document.getElementById(hash.slice(1))?.scrollIntoView();
    }, [hash, importedTitle, pathname]);

    return (
        <WorkspacePage>
            <div className="mx-auto max-w-6xl pb-10">
                {section === "about" ? (
                    <GuideAbout brand={brand} />
                ) : section === "help" ? (
                    <GuideHelp />
                ) : legacyCopy ? (
                    <article className="max-w-3xl space-y-5 py-8 leading-7">
                        <Link to="/blog" className="underline">
                            {t("creator.blog")}
                        </Link>
                        <h1 className="guide-title">{legacyCopy[0]}</h1>
                        {legacyCopy.slice(1).map((part) => (
                            <p key={part}>{part}</p>
                        ))}
                        {existingGuides[legacy].links.map(([label, to]) => (
                            <Link key={to} className="mr-4 underline" to={to}>
                                {t(label)}
                            </Link>
                        ))}
                    </article>
                ) : slug && !importedTitle ? (
                    <div className="space-y-3 py-8">
                        <p>{guideCopy[locale].empty}</p>
                        <Link to="/blog" className="underline">
                            {t("creator.blog")}
                        </Link>
                    </div>
                ) : (
                    <ReferenceBlog slug={slug} hash={hash} />
                )}
            </div>
        </WorkspacePage>
    );
}
