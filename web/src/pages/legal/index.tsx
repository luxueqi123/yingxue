import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

import { InterfaceLanguageSelect } from "@/components/layout/interface-language-select";
import { getAuthSettings } from "@/services/api/auth";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import { legalCopy, PRIVACY_CONTACT, PRIVACY_UPDATED } from "./privacy-content";

const acceptableUseHeading = /^[一二三四五六七八九十]+、\s*内容合规与用户承诺/u;

export default function LegalPage({ kind }: { kind: "privacy" | "terms" | "refund" | "acceptable-use" }) {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const copy = legalCopy[locale];
    const brand = useAppearanceStore(state => state.appearance.brandName);
    const scroll = useRef<HTMLElement>(null);
    const { hash } = useLocation();
    const readsTerms = kind === "terms" || kind === "acceptable-use";
    const terms = useQuery({ queryKey: ["public-legal-terms"], queryFn: getAuthSettings, enabled: readsTerms, staleTime: 0, retry: 1 });
    const agreement = terms.data?.agreementContent?.trim();
    const documentLinks = {
        privacy: { path: "/privacy", label: copy.privacy },
        terms: { path: "/terms", label: copy.terms },
        refund: { path: "/legal/refund", label: t("creator.refundPolicy") },
        "acceptable-use": { path: "/legal/acceptable-use", label: t("creator.acceptableUse") },
    };
    const title = (kind === "terms" && terms.data?.agreementTitle?.trim().replace(/^《|》$/g, "")) || documentLinks[kind].label;
    const useSection = kind === "acceptable-use" ? agreement?.split(/(?=^[一二三四五六七八九十]+、)/mu).find((section) => acceptableUseHeading.test(section))?.trim() : undefined;

    useEffect(() => {
        const previous = document.title;
        document.title = `${title} · ${brand}`;
        return () => { document.title = previous; };
    }, [brand, title]);

    useEffect(() => { scroll.current?.scrollTo(0, 0); }, [kind]);
    useEffect(() => {
        if (hash === "#acceptable-use" && terms.data) document.getElementById("acceptable-use")?.scrollIntoView();
    }, [hash, terms.data]);

    return <main ref={scroll} lang={locale} className="h-dvh overflow-y-auto bg-[var(--bg-page)] font-sans text-[var(--fg-default)]">
        <div className="mx-auto max-w-4xl px-5 py-7 sm:px-10 sm:py-10">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-6">
                <Link to="/" className="text-xl font-semibold">{brand}</Link>
                <div className="flex flex-wrap items-center gap-4"><InterfaceLanguageSelect /><Link to="/" className="text-sm underline underline-offset-4">{copy.home}</Link></div>
            </header>
            <nav className="my-7 flex flex-wrap gap-6 text-sm">
                {Object.entries(documentLinks).map(([key, { label, path }]) => (
                    <Link key={key} to={path} aria-current={kind === key ? "page" : undefined} className={kind === key ? "font-semibold underline underline-offset-4" : "underline-offset-4 hover:underline"}>
                        {label}
                    </Link>
                ))}
            </nav>
            <article aria-labelledby="legal-document-title" className="pb-10 text-base leading-8">
                <h1 id="legal-document-title" className="mb-6 break-words text-3xl font-semibold leading-tight sm:text-4xl">{title}</h1>
                {kind === "privacy" ? <>
                    <p className="mb-6 text-sm text-[var(--fg-muted)]">{copy.updated}: <time dateTime={PRIVACY_UPDATED}>{PRIVACY_UPDATED}</time></p>
                    <p>{copy.intro}</p>
                    {copy.sections.map(section => <section key={section.title} className="mt-8"><h2 className="mb-3 text-xl font-semibold">{section.title}</h2><p>{section.body}</p></section>)}
                    <section className="mt-8"><h2 className="mb-3 text-xl font-semibold">{copy.contact}</h2><a className="break-all underline underline-offset-4" href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a></section>
                </> : null}
                {kind === "refund" ? (
                    <>
                        <section className="mt-8">
                            <h2 className="mb-3 text-xl font-semibold">{t("creator.billing")}</h2>
                            <p>{t("creator.helpRefund")}</p>
                            <div className="mt-3 flex flex-wrap gap-4">
                                <Link className="underline underline-offset-4" to="/wallet">{t("creator.billing")}</Link>
                                <Link className="underline underline-offset-4" to="/help#support">{t("creator.contactSupport")}</Link>
                            </div>
                        </section>
                        <section className="mt-8">
                            <h2 className="mb-3 text-xl font-semibold">{t("creator.faqCredits")}</h2>
                            <p>{t("creator.aboutBillingFailed")}</p>
                        </section>
                    </>
                ) : null}
                {readsTerms && terms.isError ? <div role="alert"><p>{copy.unavailable}</p><button type="button" className="mt-4 underline underline-offset-4" onClick={() => void terms.refetch()}>{copy.retry}</button></div> : null}
                {readsTerms && terms.isPending ? <p role="status">{copy.loading}</p> : null}
                {kind === "terms" && terms.isSuccess ? (
                    agreement ? (
                        <div data-testid="legal-terms-content" className="whitespace-pre-wrap break-words">
                            {agreement.split(/(?=^[一二三四五六七八九十]+、)/mu).map((section, index) => (
                                <span key={index} id={acceptableUseHeading.test(section) ? "acceptable-use" : undefined}>{section}</span>
                            ))}
                        </div>
                    ) : <p role="status">{copy.empty}</p>
                ) : null}
                {kind === "acceptable-use" && terms.isSuccess ? (
                    <>
                        <p className="whitespace-pre-wrap break-words">{useSection || t("creator.helpUsageRights")}</p>
                        <Link className="mt-4 inline-block underline underline-offset-4" to="/terms#acceptable-use">{copy.terms}</Link>
                    </>
                ) : null}
            </article>
        </div>
    </main>;
}
