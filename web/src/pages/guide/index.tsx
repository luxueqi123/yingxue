import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { GuideAbout } from "./guide-about";
import { GuideHelp } from "./guide-help";
import { guideCopy } from "./content";
import { ReferenceBlog, referenceArticleTitle } from "./reference-blog";
import "./guide.css";
import "./guide-editorial.css";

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

export default function GuidePage() {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const { pathname, hash } = useLocation();
    const { slug } = useParams();
    const brand = useAppearanceStore((s) => s.appearance.brandName);
    const legacy = existingGuides.findIndex((article) => article.slug === slug);
    const legacyCopy = guideCopy[locale].guides[legacy];
    const importedTitle = referenceArticleTitle(slug, brand);
    const section = pathname === "/about" ? "about" : pathname === "/help" ? "help" : "blog";
    const wideBlog = section === "blog" && (!slug || Boolean(importedTitle));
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
        <WorkspacePage fluid={wideBlog || section === "help"} className="guide-editorial-surface">
            <div className={wideBlog || section === "help" ? undefined : "mx-auto max-w-6xl pb-10"}>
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
