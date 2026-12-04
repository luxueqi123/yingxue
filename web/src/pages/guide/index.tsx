import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation, useParams } from "react-router";
import { Input } from "antd";
import { AppChangelogButton } from "@/components/layout/app-changelog-modal";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { canvasToolLaunchPath } from "@/lib/canvas/canvas-tool-launch";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { legalCopy, PRIVACY_CONTACT } from "@/pages/legal/privacy-content";
import videoCover from "@/assets/home-tools/portrait-studio.webp";
import previsCover from "@/assets/home-tools/director-guide.webp";
import studioCover from "@/assets/home-tools/script-creation.webp";
import { guideCopy } from "./content";

const articles = [
    { slug: "video-remix", cover: videoCover, links: [["creator.templates", "/video-templates"]] },
    {
        slug: "stage-a-shot",
        cover: previsCover,
        links: [
            ["creator.director", canvasToolLaunchPath("director")],
            ["creator.world", canvasToolLaunchPath("world")],
        ],
    },
    { slug: "team-seats", cover: studioCover, links: [["creator.pricing", "/pricing?audience=team"]] },
] as const;

export default function GuidePage() {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const copy = guideCopy[locale];
    const { pathname, hash } = useLocation();
    const { slug } = useParams();
    const brand = useAppearanceStore((s) => s.appearance.brandName);
    const [query, setQuery] = useState("");
    const index = articles.findIndex((a) => a.slug === slug);
    const active = index >= 0 ? articles[index] : undefined;
    const section = pathname === "/about" ? "about" : pathname === "/help" ? "help" : "blog";
    const navigation = { blog: t("creator.blog"), help: t("creator.tutorials"), about: t("creator.aboutUs") };
    const title = active ? copy.guides[index][0] : navigation[section];
    const search = section === "help" ? query.trim().toLocaleLowerCase() : "";
    const visible = articles.map((article, i) => ({ ...article, words: copy.guides[i] })).filter((a) => a.words.some((part) => part.toLocaleLowerCase().includes(search)));

    useEffect(() => {
        const previous = document.title;
        document.title = `${title} · ${brand}`;
        return () => {
            document.title = previous;
        };
    }, [brand, title]);

    useEffect(() => {
        if (hash === "#contact") document.getElementById("contact")?.scrollIntoView();
    }, [hash, section]);

    return (
        <WorkspacePage>
            <div className="mx-auto max-w-6xl space-y-6 pb-10">
                <nav className="flex flex-wrap items-center gap-4 border-b border-border pb-3">
                    {(["blog", "help", "about"] as const).map((id) => (
                        <NavLink key={id} to={`/${id}`} className={({ isActive }) => (isActive ? "font-semibold text-foreground underline underline-offset-8" : "text-foreground/75 hover:text-foreground")}>
                            {navigation[id]}
                        </NavLink>
                    ))}
                    <AppChangelogButton showLabel className="inline-flex items-center gap-1.5 text-foreground/75 hover:text-foreground" />
                </nav>
                <PageHeader title={title} />
                {section === "about" ? (
                    <div className="space-y-12">
                        <section className="grid gap-6 rounded-2xl border border-border bg-surface p-6 md:grid-cols-[2fr_3fr] md:p-12">
                            <h2 className="text-3xl font-semibold leading-tight">{t("creator.aboutWhy", { brand })}</h2>
                            <div className="space-y-5 text-base leading-8">
                                <p>{copy.intro}</p>
                                <div className="flex flex-wrap gap-5">
                                    <Link className="underline underline-offset-4" to="/help">
                                        {navigation.help}
                                    </Link>
                                    <Link className="underline underline-offset-4" to="/help#contact">
                                        {legalCopy[locale].contact}
                                    </Link>
                                </div>
                            </div>
                        </section>
                        <section className="grid gap-6 rounded-2xl border border-border bg-surface p-6 md:grid-cols-[2fr_3fr] md:p-12">
                            <h2 className="text-3xl font-semibold leading-tight">{t("creator.aboutCanvas")}</h2>
                            <div className="space-y-5 text-base leading-8">
                                <p>{t("creator.aboutCanvasBody")}</p>
                                <div className="flex flex-wrap gap-5">
                                    <Link className="underline underline-offset-4" to="/canvas">
                                        {t("nav.sidebar.canvas")}
                                    </Link>
                                    <Link className="underline underline-offset-4" to="/blog/stage-a-shot">
                                        {copy.guides[1][0]}
                                    </Link>
                                </div>
                            </div>
                        </section>
                        <div className="flex flex-wrap gap-5">
                            <Link className="underline underline-offset-4" to="/privacy">
                                {legalCopy[locale].privacy}
                            </Link>
                            <Link className="underline underline-offset-4" to="/terms">
                                {legalCopy[locale].terms}
                            </Link>
                        </div>
                    </div>
                ) : active ? (
                    <article className="max-w-3xl space-y-5 leading-7">
                        <img className="max-h-64 w-full rounded-xl object-cover" src={active.cover} alt="" />
                        {copy.guides[index].slice(1).map((paragraph) => (
                            <p key={paragraph}>{paragraph}</p>
                        ))}
                        <div className="flex flex-wrap gap-5">
                            {active.links.map(([label, to]) => (
                                <Link key={to} className="font-medium underline underline-offset-4" to={to}>
                                    {t(label)}
                                </Link>
                            ))}
                        </div>
                    </article>
                ) : slug ? (
                    <p>
                        {copy.empty} ·{" "}
                        <Link to="/blog" className="underline">
                            {navigation.blog}
                        </Link>
                    </p>
                ) : (
                    <>
                        {section === "help" && <Input.Search aria-label={copy.search} placeholder={copy.search} allowClear value={query} onChange={(event) => setQuery(event.target.value)} className="max-w-md" />}
                        {section === "help" ? (
                            <div className="max-w-3xl divide-y divide-border">
                                {visible.map((article) => (
                                    <details key={article.slug} className="py-3">
                                        <summary className="cursor-pointer font-medium">{article.words[0]}</summary>
                                        <p className="my-3 leading-7">{article.words[1]}</p>
                                        <p className="mb-3 leading-7">{article.words[2]}</p>
                                        <div className="flex flex-wrap gap-5">
                                            {article.links.map(([label, to]) => (
                                                <Link key={to} className="underline underline-offset-4" to={to}>
                                                    {t(label)}
                                                </Link>
                                            ))}
                                        </div>
                                    </details>
                                ))}
                                {!visible.length && (
                                    <p role="status" className="py-3">
                                        {copy.empty}
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                                {visible.map((article) => (
                                    <Link key={article.slug} to={`/blog/${article.slug}`} className="group overflow-hidden rounded-xl border border-border bg-surface hover:border-foreground/40">
                                        <img className="aspect-video w-full object-cover" src={article.cover} alt="" loading="lazy" />
                                        <h2 className="p-4 font-semibold group-hover:underline">{article.words[0]}</h2>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </>
                )}
                {section === "help" && (
                    <section id="contact" className="space-y-2 rounded-xl border border-border bg-surface p-5">
                        <h2 className="font-semibold">{legalCopy[locale].contact}</h2>
                        <a className="break-all underline underline-offset-4" href={`mailto:${PRIVACY_CONTACT}`}>
                            {PRIVACY_CONTACT}
                        </a>
                    </section>
                )}
            </div>
        </WorkspacePage>
    );
}
