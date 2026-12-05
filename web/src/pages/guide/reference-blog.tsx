import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { ArrowRight } from "lucide-react";
import { authPageURL } from "@/lib/auth-entry";
import { useUserStore } from "@/stores/use-user-store";
import source from "./reference-blog/index.json";

type ArticleBody = { html: string; headings: { id: string; title: string }[] };

const articles = import.meta.glob<{ default: ArticleBody }>("./reference-blog/articles/*.json");
const categoryKeys: Record<string, string> = {
    产品教程: "creator.tutorials",
    工具对比: "creator.blogComparisons",
    行业与模型: "creator.blogModels",
    官方动态: "creator.blogNews",
};

export function referenceArticleTitle(slug: string | undefined) {
    return source.articles.find((article) => article.slug === slug)?.title;
}

type Article = (typeof source)["articles"][number];

function ArticleMeta({ article }: { article: Article }) {
    return (
        <span className="guide-article-meta">
            <span>{article.author}</span>
            <time dateTime={article.date}>{article.date}</time>
        </span>
    );
}

export function ReferenceBlog({ slug, hash }: { slug?: string; hash: string }) {
    const { t } = useTranslation();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const [category, setCategory] = useState("");
    const [figure, setFigure] = useState<{ article: string; src: string; caption: string }>();
    const index = source.articles.findIndex((item) => item.slug === slug);
    const selected = source.articles[index];
    const loadContent = selected ? articles[`./reference-blog/articles/${selected.slug}.json`] : undefined;
    const { data, error, refetch } = useQuery({
        queryKey: ["creator-blog", selected?.slug],
        queryFn: async () => (await loadContent!()).default,
        enabled: Boolean(loadContent),
        staleTime: Infinity,
    });
    useEffect(() => {
        if (data && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    }, [data, hash]);

    if (selected) {
        const [previous, next] = [source.articles[index - 1], source.articles[index + 1]];
        return (
            <div className="guide-reading-layout">
                {data?.headings.length ? (
                    <aside className="guide-toc" aria-label={t("creator.blogContents")}>
                        <strong>{t("creator.blogContents")}</strong>
                        {data.headings.map((entry) => (
                            <a key={entry.id} href={`#${entry.id}`}>
                                {entry.title}
                            </a>
                        ))}
                    </aside>
                ) : null}
                <article lang="zh-CN">
                    <Link className="text-sm text-muted-foreground hover:underline" to="/blog">
                        {t("creator.blog")}
                    </Link>
                    <header className="my-5 space-y-3">
                        <span className="guide-category">{t(categoryKeys[selected.category])}</span>
                        <h1 className="guide-title">{selected.title}</h1>
                        <ArticleMeta article={selected} />
                    </header>
                    <img className="guide-article-cover" src={selected.cover} alt="" referrerPolicy="no-referrer" />
                    {error ? (
                        <button type="button" className="mt-4 underline" onClick={() => void refetch()}>
                            {t("authRetry")}
                        </button>
                    ) : null}
                    {data ? (
                        <div
                            className="guide-article-body"
                            onClick={(event) => {
                                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
                                const selectedFigure = event.target.closest<HTMLAnchorElement>("a[data-guide-figure]");
                                if (!selectedFigure) return;
                                event.preventDefault();
                                setFigure({ article: selected.slug, src: selectedFigure.href, caption: selectedFigure.querySelector("img")?.alt || selected.title });
                            }}
                            dangerouslySetInnerHTML={{ __html: data.html }}
                        />
                    ) : null}
                    {figure?.article === selected.slug && (
                        <AppModal open title={figure.caption} width={1120} footer={null} onCancel={() => setFigure(undefined)}>
                            <img className="guide-figure-preview" src={figure.src} alt={figure.caption} />
                        </AppModal>
                    )}
                    <nav className="guide-related" aria-label={t("creator.blog")}>
                        {previous ? <Link to={`/blog/${previous.slug}`}>← {previous.title}</Link> : null}
                        {next ? <Link to={`/blog/${next.slug}`}>{next.title} →</Link> : null}
                    </nav>
                    <div className="guide-related">
                        <Link to={signedIn ? "/canvas?mode=new" : authPageURL("login", "/canvas?mode=new")}>{t("creator.newProject")}</Link>
                        <a href={`https://dramacanva.com/zh/blog/${selected.slug}`} rel="noreferrer">
                            DramaCanvas
                        </a>
                    </div>
                </article>
            </div>
        );
    }

    const [featured, ...remainder] = source.articles;
    const visible = category ? remainder.filter((article) => article.category === category) : remainder;
    return (
        <div className="guide-blog-index">
            <header className="guide-blog-intro">
                <h1 className="guide-title">{t("creator.blogTitle")}</h1>
                <p>{t("creator.blogSubtitle")}</p>
            </header>
            <Link to={`/blog/${featured.slug}`} className="guide-blog-featured">
                <img src={featured.cover} alt="" referrerPolicy="no-referrer" />
                <div>
                    <span className="guide-category">{t(categoryKeys[featured.category])}</span>
                    <h2>{featured.title}</h2>
                    <p>{featured.excerpt}</p>
                    <ArticleMeta article={featured} />
                    <span className="guide-blog-read">
                        {t("creator.blogRead")}
                        <ArrowRight aria-hidden size={15} />
                    </span>
                </div>
            </Link>
            <section className="guide-blog-directory" aria-labelledby="guide-blog-list-title">
                <div className="guide-blog-filter" aria-label={t("creator.blogArticles")}>
                    {["", ...source.categories].map((item) => {
                        const count = item ? remainder.filter((article) => article.category === item).length : remainder.length;
                        return (
                            count > 0 && (
                                <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>
                                    {item ? t(categoryKeys[item]) : t("creator.all")} <span>{count.toLocaleString()}</span>
                                </button>
                            )
                        );
                    })}
                </div>
                <div className="guide-blog-grid-heading">
                    <h2 id="guide-blog-list-title">{category ? t(categoryKeys[category]) : t("creator.all")}</h2>
                    <span role="status">{t("creator.blogArticleCount", { count: visible.length })}</span>
                </div>
                <div className="guide-blog-grid">
                    {visible.map((article) => (
                        <Link key={article.slug} to={`/blog/${article.slug}`} className="guide-blog-card">
                            <img src={article.cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                            <div>
                                <span className="guide-category">{t(categoryKeys[article.category])}</span>
                                <h3>{article.title}</h3>
                                <p>{article.excerpt}</p>
                                <ArticleMeta article={article} />
                                <span className="guide-blog-read">
                                    {t("creator.blogRead")}
                                    <ArrowRight aria-hidden size={14} />
                                </span>
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        </div>
    );
}
