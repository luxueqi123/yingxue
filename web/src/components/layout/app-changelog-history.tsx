import { useId, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router";
import { currentLocale } from "@/i18n";

const categories = { 新增: "creator.changelogAdded", 优化: "creator.changelogImproved", 修复: "creator.changelogFixed", 模型: "creator.changelogModels" } as const;
type Category = keyof typeof categories;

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
    const recent = compact ? releases.filter((release) => release.date && calendar.includes(release.date)) : [];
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

    return (
        <div className="app-changelog-history">
            {compact ? (
                <>
                    <p className="app-changelog-summary">{t("creator.changelogRecent", { releases: recent.length, changes: recent.reduce((sum, release) => sum + release.count, 0) })}</p>
                    <div className="app-changelog-calendar" role="group" aria-label={t("creator.changelogRecentDates")}>
                        {calendar.map((date) => {
                            const release = recent.find((entry) => entry.date === date);
                            const label = dayFmt.format(new Date(`${date}T00:00:00Z`));
                            return release ? (
                                <button
                                    key={date}
                                    type="button"
                                    title={date}
                                    aria-label={date}
                                    onClick={() => {
                                        const target = document.getElementById(entryId(release));
                                        if (target instanceof HTMLDetailsElement) {
                                            target.open = true;
                                            target.scrollIntoView({ block: "nearest" });
                                        }
                                    }}
                                >
                                    {label}
                                </button>
                            ) : (
                                <time key={date} dateTime={date} title={date}>
                                    {label}
                                </time>
                            );
                        })}
                    </div>
                </>
            ) : (
                <div className="app-changelog-filters" role="group" aria-label={t("layoutExtrasUi.changelog")}>
                    {(["all", ...Object.keys(categories)] as ("all" | Category)[]).map((category) => (
                        <button key={category} type="button" aria-pressed={filter === category} onClick={() => setFilter(category)}>
                            {t(category === "all" ? "creator.all" : categories[category])}
                        </button>
                    ))}
                </div>
            )}
            {groups.size === 0 ? <p className="app-changelog-summary">{t("creator.changelogEmpty")}</p> : null}
            {Array.from(groups, ([month, group]) => (
                <section key={month}>
                    {!compact && <h2>{month ? monthFmt.format(new Date(`${month}-01T00:00:00Z`)) : t("creator.changelogEarlier")}</h2>}
                    {group.map((release, index) => (
                        <details id={entryId(release)} key={`${release.id}-${filter}`} open={!compact || index === 0} className="border-b border-border last:border-b-0">
                            <summary className="app-changelog-section-heading cursor-pointer select-none">
                                {release.date && (
                                    <time className="mr-2" dateTime={release.date}>
                                        {dayFmt.format(new Date(`${release.date}T00:00:00Z`))}
                                    </time>
                                )}
                                {release.title === "Unreleased" ? t("account.layout.changelog.unreleased") : release.title}
                            </summary>
                            {release.parts
                                .filter((part) => filter === "all" || part.category === filter)
                                .map((part, partIndex) => (
                                    <ReactMarkdown key={partIndex} components={markdownComponents}>
                                        {part.markdown}
                                    </ReactMarkdown>
                                ))}
                        </details>
                    ))}
                </section>
            ))}
        </div>
    );
}
