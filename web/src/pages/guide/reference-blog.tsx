import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { ArrowRight } from "lucide-react";
import { authPageURL } from "@/lib/auth-entry";
import { useUserStore } from "@/stores/use-user-store";
import source from "./reference-blog/index.json";

type ArticleBody = { html: string; headings: { id: string; title: string }[] };

const articles = import.meta.glob<{ default: ArticleBody }>("./reference-blog/articles/*.json");
const categoryKeys: Record<string, string> = {
    产品教程: "creator.blogProductTutorials",
    工具对比: "creator.blogComparisons",
    行业与模型: "creator.blogModels",
    官方动态: "creator.blogNews",
};

const categoryRoutes: Record<string, string> = { 产品教程: "guide", 工具对比: "compare", 行业与模型: "models", 官方动态: "news" };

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
    const [params, setParams] = useSearchParams();
    const category = source.categories.find((item) => categoryRoutes[item] === params.get("category"));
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
        const contents = data?.headings.map((entry) => (
            <li key={entry.id}>
                <a href={`#${entry.id}`} aria-current={hash === `#${entry.id}` ? "location" : undefined}>
                    {entry.title}
                </a>
            </li>
        ));
        return (
            <div className="guide-reading-layout">
                {contents?.length ? (
                    <aside className="guide-toc" aria-label={t("creator.blogContents")}>
                        <strong>{t("creator.blogContents")}</strong>
                        <ul>{contents}</ul>
                    </aside>
                ) : null}
                <article lang="zh-CN">
                    <nav className="guide-article-crumbs" aria-label={t("creator.blog")}>
                        <Link to="/blog">{t("creator.blog")}</Link>
                        <span aria-hidden>›</span>
                        <Link to={`/blog?category=${categoryRoutes[selected.category]}`}>{t(categoryKeys[selected.category])}</Link>
                    </nav>
                    <header className="guide-article-heading">
                        <h1 className="guide-title">{selected.title}</h1>
                        <ArticleMeta article={selected} />
                    </header>
                    <img className="guide-article-cover" src={selected.cover} alt="" referrerPolicy="no-referrer" />
                    {contents?.length ? (
                        <details className="guide-toc-mobile">
                            <summary>{t("creator.blogContents")}</summary>
                            <ul>{contents}</ul>
                        </details>
                    ) : null}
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

    const featured = category ? undefined : source.articles[0];
    const visible = source.articles.filter((article) => (category ? article.category === category : article.slug !== featured?.slug));
    return (
        <div className="guide-blog-index">
            <header className="guide-blog-intro">
                <h1 className="guide-title">{t("creator.blogTitle")}</h1>
                <p>{t("creator.blogSubtitle")}</p>
            </header>
            <nav className="guide-blog-filter" aria-label={t("creator.blogArticles")}>
                {[undefined, ...source.categories].map((item) => (
                    <button
                        key={item ?? "all"}
                        type="button"
                        aria-pressed={category === item}
                        onClick={() => {
                            const next = new URLSearchParams(params);
                            if (item) next.set("category", categoryRoutes[item]);
                            else next.delete("category");
                            setParams(next, { preventScrollReset: true });
                        }}
                    >
                        {item ? t(categoryKeys[item]) : t("creator.all")}
                    </button>
                ))}
            </nav>
            {featured && (
                <Link to={`/blog/${featured.slug}`} className="guide-blog-featured">
                    <span className="guide-blog-cover">
                        <img src={featured.cover} alt="" referrerPolicy="no-referrer" />
                    </span>
                    <div className="guide-blog-card-body">
                        <div className="guide-blog-lead-meta">
                            <span className="guide-category">{t(categoryKeys[featured.category])}</span>
                            <time dateTime={featured.date}>{featured.date}</time>
                        </div>
                        <h2>{featured.title}</h2>
                        <p>{featured.excerpt}</p>
                        <span className="guide-article-meta">{featured.author}</span>
                        <span className="guide-blog-read">
                            {t("creator.blogRead")}
                            <ArrowRight aria-hidden size={16} />
                        </span>
                    </div>
                </Link>
            )}
            <section className="guide-blog-directory" aria-labelledby="guide-blog-list-title">
                <div className="guide-blog-grid-heading">
                    <h2 id="guide-blog-list-title">{category ? t(categoryKeys[category]) : t("creator.all")}</h2>
                    <span role="status">{t("creator.blogArticleCount", { count: visible.length })}</span>
                </div>
                <div className="guide-blog-grid">
                    {visible.map((article) => (
                        <Link key={article.slug} to={`/blog/${article.slug}`} className="guide-blog-card">
                            <span className="guide-blog-cover">
                                <img src={article.cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                                <span className="guide-category">{t(categoryKeys[article.category])}</span>
                            </span>
                            <div className="guide-blog-card-body">
                                <h3>{article.title}</h3>
                                <ArticleMeta article={article} />
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        </div>
    );
}
