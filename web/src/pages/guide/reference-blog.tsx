import { useQuery } from "@tanstack/react-query";
import { App } from "antd";
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { ArrowRight } from "lucide-react";
import { authPageURL } from "@/lib/auth-entry";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";
import source from "./reference-blog/index.json";

function localizeBrandText(text: string, brand: string) {
    return text.replace(/(?:https?:\/\/)?(?:www\.)?dramacanvas?\.com/gi, "tianyayingxue.cn").replace(/DramaCanvas|DramaCanva/gi, brand);
}

type ArticleBody = { html: string; headings: { id: string; title: string }[] };

const articles = import.meta.glob<{ default: ArticleBody }>("./reference-blog/articles/*.json");
const categoryKeys: Record<string, string> = {
    产品教程: "creator.blogProductTutorials",
    工具对比: "creator.blogComparisons",
    行业与模型: "creator.blogModels",
    官方动态: "creator.blogNews",
};

const categoryRoutes: Record<string, string> = { 产品教程: "guide", 工具对比: "compare", 行业与模型: "models", 官方动态: "news" };

function articleWithCopyActions(article: ArticleBody, copyLabel: string) {
    const template = document.createElement("template");
    template.innerHTML = article.html;
    for (const { id } of article.headings) {
        const section = template.content.getElementById(id);
        const heading = section?.matches("h2") ? section : section?.querySelector(":scope > h2");
        if (!heading) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "guide-copy-anchor";
        button.dataset.guideCopyAnchor = id;
        button.setAttribute("aria-label", `${copyLabel} #${id}`);
        button.textContent = "#";
        heading.append(button);
    }
    for (const block of template.content.querySelectorAll("pre")) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "guide-copy-snippet";
        button.dataset.guideCopySnippet = "";
        button.textContent = copyLabel;
        block.before(button);
    }
    return template.innerHTML;
}

export function referenceArticleTitle(slug: string | undefined, brand = "映雪TV") {
    const title = source.articles.find((article) => article.slug === slug)?.title;
    return title ? localizeBrandText(title, brand) : undefined;
}

type Article = (typeof source)["articles"][number];

function estimatedReadMinutes(article: Article) {
    const base = Math.max(3, Math.round((article.title.length + (article.excerpt?.length ?? 60)) / 12));
    return Math.min(35, base);
}

function ArticleMeta({ article, brand }: { article: Article; brand: string }) {
    return (
        <span className="guide-article-meta">
            <span>{localizeBrandText(article.author, brand)}</span>
            <span>{estimatedReadMinutes(article)} 分钟阅读</span>
            <time dateTime={article.date}>{article.date}</time>
        </span>
    );
}

function ArticlePreview({ article, eager = false, children }: { article: Article; eager?: boolean; children?: ReactNode }) {
    return (
        <span className="guide-blog-cover" style={{ backgroundImage: `url(${article.coverPlaceholder})` }}>
            <img src={article.coverPreview} alt="" loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" />
            {children}
        </span>
    );
}

export function ReferenceBlog({ slug, hash }: { slug?: string; hash: string }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const brand = useAppearanceStore((state) => state.appearance.brandName) || "映雪TV";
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
    const copyLabel = t("agentLocalUiCopy");
    const articleHTML = useMemo(() => (data ? localizeBrandText(articleWithCopyActions(data, copyLabel), brand) : ""), [brand, data, copyLabel]);
    useEffect(() => {
        if (data && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    }, [data, hash]);

    if (selected) {
        const [previous, next] = [source.articles[index - 1], source.articles[index + 1]];
        const related = source.articles.filter((article) => article.category === selected.category && article.slug !== selected.slug).slice(0, 3);
        const openCanvas = signedIn ? "/canvas?mode=new" : authPageURL("login", "/canvas?mode=new");
        const handleArticleClick = async (event: MouseEvent<HTMLDivElement>) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
            const copyButton = event.target.closest<HTMLButtonElement>("button[data-guide-copy-anchor], button[data-guide-copy-snippet]");
            if (copyButton) {
                const anchor = copyButton.dataset.guideCopyAnchor;
                const url = new URL(window.location.href);
                if (anchor) url.hash = anchor;
                const value = anchor ? url.href : copyButton.nextElementSibling?.textContent?.trim();
                if (!value) return;
                try {
                    await navigator.clipboard.writeText(value);
                    message.success(t("creator.copied"));
                } catch {
                    message.error(t("followupUi.copyManually"));
                }
                return;
            }
            const selectedFigure = event.target.closest<HTMLAnchorElement>("a[data-guide-figure]");
            if (!selectedFigure) return;
            event.preventDefault();
            setFigure({ article: selected.slug, src: selectedFigure.href, caption: selectedFigure.querySelector("img")?.alt || selected.title });
        };
        const contents = data?.headings.map((entry) => (
            <li key={entry.id}>
                <a href={`#${entry.id}`} aria-current={hash === `#${entry.id}` ? "location" : undefined}>
                    {localizeBrandText(entry.title, brand)}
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
                        <h1 className="guide-title">{localizeBrandText(selected.title, brand)}</h1>
                        <ArticleMeta article={selected} brand={brand} />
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
                    {data ? <div className="guide-article-body" onClick={(event) => void handleArticleClick(event)} dangerouslySetInnerHTML={{ __html: articleHTML }} /> : null}
                    {figure?.article === selected.slug && (
                        <AppModal open title={figure.caption} width={1120} footer={null} onCancel={() => setFigure(undefined)}>
                            <img className="guide-figure-preview" src={figure.src} alt={figure.caption} />
                        </AppModal>
                    )}
                    <nav className="guide-related" aria-label={t("creator.blog")}>
                        {previous ? <Link to={`/blog/${previous.slug}`}>← {localizeBrandText(previous.title, brand)}</Link> : null}
                        {next ? <Link to={`/blog/${next.slug}`}>{localizeBrandText(next.title, brand)} →</Link> : null}
                    </nav>
                    <div className="guide-related">
                        <Link to={openCanvas}>{t("creator.openCanvas")}</Link>
                        <Link to="/blog">返回全部文章</Link>
                    </div>
                    {related.length ? (
                        <section className="guide-article-related" aria-label={t("creator.blogRelated")}>
                            <h2>{t("creator.blogRelated")}</h2>
                            <div className="guide-blog-grid">
                                {related.map((article) => (
                                    <Link key={article.slug} className="guide-blog-card" to={`/blog/${article.slug}`}>
                                        <ArticlePreview article={article} />
                                        <h3>{localizeBrandText(article.title, brand)}</h3>
                                    </Link>
                                ))}
                            </div>
                        </section>
                    ) : null}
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
                    <ArticlePreview article={featured} eager />
                    <div className="guide-blog-card-body">
                        <div className="guide-blog-lead-meta">
                            <span className="guide-category">{t(categoryKeys[featured.category])}</span>
                            <span>{estimatedReadMinutes(featured)} 分钟阅读</span>
                            <time dateTime={featured.date}>{featured.date}</time>
                        </div>
                        <h2>{localizeBrandText(featured.title, brand)}</h2>
                        <p>{localizeBrandText(featured.excerpt, brand)}</p>
                        <span className="guide-article-meta">{localizeBrandText(featured.author, brand)}</span>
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
                    {visible.map((article, index) => (
                        <Link key={article.slug} to={`/blog/${article.slug}`} className="guide-blog-card">
                            <ArticlePreview article={article} eager={index < 6}>
                                <span className="guide-category">{t(categoryKeys[article.category])}</span>
                            </ArticlePreview>
                            <div className="guide-blog-card-body">
                                <h3>{localizeBrandText(article.title, brand)}</h3>
                                <ArticleMeta article={article} brand={brand} />
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        </div>
    );
}
