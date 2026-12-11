import { useId, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router";
import { currentLocale } from "@/i18n";

const categories = { 新增: "creator.changelogAdded", 优化: "creator.changelogImproved", 修复: "creator.changelogFixed", 模型: "creator.changelogModels" } as const;
type Category = keyof typeof categories;

const categoryToneClass: Record<Category, string> = {
    新增: "is-added",
    优化: "is-improved",
    修复: "is-fixed",
    模型: "is-models",
};

function versionDate(version: string) {
    const match = /^v(20\d{2})\.(\d{1,2})\.(\d{1,2})-yingxue\./.exec(version);
    return match && `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

const releases = __APP_CHANGELOG__
    .split(/^## /m)
    .slice(1)
    .map((section, index) => {
        const newline = section.indexOf("\n");
        const heading = section.slice(0, newline).trim();
        const version = heading.replace(/ \(\d{4}-\d{2}-\d{2}\)$/, "");
        const published = heading.match(/\((\d{4}-\d{2}-\d{2})\)$/)?.[1];
        const title = index === 0 && version === "Unreleased" && versionDate(__APP_VERSION__) ? __APP_VERSION__ : version;
        const markdown = section.slice(newline + 1).trim();
        const parts = markdown
            .split(/(?=^### )/m)
            .filter(Boolean)
            .map((part) => ({
                category: /^### (新增|优化|修复|模型)(?:[、：:]|[ \t]*$)/m.exec(part)?.[1] as Category | undefined,
                markdown: part.trim(),
            }));
        return { id: `${index}`, title, date: published || versionDate(title), parts, count: markdown.match(/^\s*[-*] /gm)?.length ?? 0 };
    });

function ChangelogLink({ href, children }: ComponentProps<"a">) {
    if (href?.startsWith("/") && !href.startsWith("//")) return <Link to={href}>{children}</Link>;
    return <a href={href}>{children}</a>;
}

const markdownComponents = {
    a: ChangelogLink,
    ul: ({ children }: ComponentProps<"ul">) => <ul className="app-changelog-list">{children}</ul>,
    p: ({ children }: ComponentProps<"p">) => <p className="app-changelog-paragraph">{children}</p>,
    code: ({ children }: ComponentProps<"code">) => <code className="app-changelog-code">{children}</code>,
};

export function AppChangelogHistory({ compact = false }: { compact?: boolean }) {
    const { t } = useTranslation();
    const scope = useId();
    const [filter, setFilter] = useState<Category | "all">("all");
    const locale = currentLocale();
    const today = new Date();
    const dayFmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
    const monthFmt = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" });
    const calendar = Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - 29 + index)).toISOString().slice(0, 10));
    const heatmapDays = Array.from({ length: 60 }, (_, index) => new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - 59 + index)).toISOString().slice(0, 10));
    const countsByDate = new Map<string, number>();
    for (const release of releases) {
        if (!release.date) continue;
        countsByDate.set(release.date, (countsByDate.get(release.date) ?? 0) + Math.max(1, release.count));
    }
    const maxRecentCount = Math.max(1, ...calendar.map((date) => countsByDate.get(date) ?? 0));
    const recentAll = releases.filter((release) => release.date && calendar.includes(release.date));
    const recentDaysCount = new Set(recentAll.map((release) => release.date)).size;
    const recentChangesCount = recentAll.reduce((sum, release) => sum + release.count, 0);
    const totalChangesCount = releases.reduce((sum, release) => sum + release.count, 0);
    const recent = compact ? recentAll : [];
    const visible = compact ? (recent.length ? recent : releases.slice(0, 5)) : releases;
    const groups = new Map<string, typeof releases>();
    for (const release of visible) {
        if (filter !== "all" && !release.parts.some((part) => part.category === filter)) continue;
        const key = compact ? "" : (release.date?.slice(0, 7) ?? "");
        const group = groups.get(key) ?? [];
        group.push(release);
        groups.set(key, group);
    }
    const entryId = (release: (typeof releases)[number]) => `${scope}-release-${release.id}`;
    const jumpToRelease = (release: (typeof releases)[number]) => {
        const target = document.getElementById(entryId(release));
        if (target instanceof HTMLDetailsElement) {
            target.open = true;
            target.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
    };
    const heatLevel = (count: number) => (count <= 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 10 ? 3 : 4);

    return (
        <div className="app-changelog-history">
            {compact ? (
                <>
                    <p className="app-changelog-summary">
                        近 30 天 · 更新 {recentAll.length} 次 · 改进 {recentChangesCount} 项
                    </p>
                    <div className="app-changelog-bars" role="group" aria-label={t("creator.changelogRecentDates")}>
                        {calendar.map((date) => {
                            const release = recentAll.find((entry) => entry.date === date);
                            const count = countsByDate.get(date) ?? 0;
                            const heightPct = count > 0 ? Math.max(22, Math.round((count / maxRecentCount) * 100)) : 8;
                            const label = `${dayFmt.format(new Date(`${date}T00:00:00Z`))} · ${count} 项更新`;
                            return release ? (
                                <button key={date} type="button" className="app-changelog-bar is-active" title={label} aria-label={label} onClick={() => jumpToRelease(release)}>
                                    <span style={{ height: `${heightPct}%` }} />
                                </button>
                            ) : (
                                <span key={date} className="app-changelog-bar" title={label} aria-hidden>
                                    <span style={{ height: `${heightPct}%` }} />
                                </span>
                            );
                        })}
                    </div>
                </>
            ) : (
                <>
                    <div className="app-changelog-overview-card">
                        <p className="app-changelog-overview-stats">
                            近 30 天更新 <strong>{recentDaysCount}</strong> 天 · <strong>{recentChangesCount}</strong> 项改进 · 累计 <strong>{releases.length}</strong> 次更新 / <strong>{totalChangesCount}</strong> 项改进
                        </p>
                        <div className="app-changelog-heatmap" role="group" aria-label="近 60 天更新活跃热力图">
                            {heatmapDays.map((date) => {
                                const count = countsByDate.get(date) ?? 0;
                                const level = heatLevel(count);
                                const release = releases.find((entry) => entry.date === date);
                                const label = `${date} · ${count} 项改进`;
                                return release ? (
                                    <button key={date} type="button" className={`app-changelog-heat-cell level-${level}`} title={label} aria-label={label} onClick={() => jumpToRelease(release)} />
                                ) : (
                                    <span key={date} className={`app-changelog-heat-cell level-${level}`} title={label} />
                                );
                            })}
                        </div>
                        <div className="app-changelog-heatmap-legend" aria-hidden>
                            <span>少</span>
                            {[0, 1, 2, 3, 4].map((level) => (
                                <i key={level} className={`app-changelog-heat-cell level-${level}`} />
                            ))}
                            <span>多</span>
                        </div>
                    </div>
                    <div className="app-changelog-filters" role="group" aria-label={t("layoutExtrasUi.changelog")}>
                        {(["all", ...Object.keys(categories)] as ("all" | Category)[]).map((category) => (
                            <button key={category} type="button" aria-pressed={filter === category} onClick={() => setFilter(category)}>
                                {t(category === "all" ? "creator.all" : categories[category])}
                            </button>
                        ))}
                    </div>
                </>
            )}
            {groups.size === 0 ? <p className="app-changelog-summary">{t("creator.changelogEmpty")}</p> : null}
            {Array.from(groups, ([month, group]) => (
                <section key={month}>
                    {!compact && (
                        <h2>
                            {month ? monthFmt.format(new Date(`${month}-01T00:00:00Z`)) : t("creator.changelogEarlier")}
                            <small className="ml-2 text-sm font-normal opacity-60">{group.length} 次更新</small>
                        </h2>
                    )}
                    {group.map((release, index) => (
                        <details id={entryId(release)} key={`${release.id}-${filter}`} open={!compact || index === 0} className="border-b border-border last:border-b-0">
                            <summary className="app-changelog-section-heading cursor-pointer select-none">
                                {release.date && (
                                    <time className="mr-2" dateTime={release.date}>
                                        {dayFmt.format(new Date(`${release.date}T00:00:00Z`))}
                                    </time>
                                )}
                                <span>{release.title === "Unreleased" ? t("account.layout.changelog.unreleased") : release.title}</span>
                                <span className="ml-auto text-xs font-normal opacity-55">{release.count} 项</span>
                            </summary>
                            {release.parts
                                .filter((part) => filter === "all" || part.category === filter)
                                .map((part, partIndex) => (
                                    <div key={partIndex} className="app-changelog-part">
                                        {part.category && <span className={`app-changelog-badge ${categoryToneClass[part.category]}`}>{part.category}</span>}
                                        <ReactMarkdown components={markdownComponents}>{part.markdown}</ReactMarkdown>
                                    </div>
                                ))}
                        </details>
                    ))}
                </section>
            ))}
        </div>
    );
}
