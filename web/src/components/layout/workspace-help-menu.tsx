import { lazy, Suspense, useState } from "react";
import { Popover } from "antd";
import { BookOpen, ChevronRight, CircleHelp, Info, LifeBuoy, ShieldCheck, Tickets } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { useUserFeedbackEnabled } from "@/lib/plugins/builtin/user-feedback";
import { legalCopy } from "@/pages/legal/privacy-content";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

const FeedbackModal = lazy(() => import("@/components/feedback/feedback-modal").then((module) => ({ default: module.FeedbackModal })));
const item = "flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-foreground/80 hover:bg-surface-hover";

export function WorkspaceHelpMenu({ collapsed, onNavigate, className }: { collapsed: boolean; onNavigate: () => void; className: string }) {
    const { t } = useTranslation();
    const { locale } = useInterfaceTranslation();
    const feedbackEnabled = useUserFeedbackEnabled();
    const [open, setOpen] = useState(false);
    const [contact, setContact] = useState<"support" | "sales" | null>(null);
    const go = () => {
        setOpen(false);
        onNavigate();
    };
    const openContact = (kind: "support" | "sales") => {
        setOpen(false);
        setContact(kind);
    };
    return (
        <>
            <Popover
                trigger="click"
                placement="rightBottom"
                open={open}
                onOpenChange={setOpen}
                content={
                    <nav aria-label={t("creator.supportMenu")} className="grid min-w-48 gap-1 text-sm">
                        <Link className={item} to="/about" onClick={go}>
                            <Info aria-hidden size={16} />
                            {t("creator.aboutUs")}
                        </Link>
                        <Link className={item} to="/help" onClick={go}>
                            <BookOpen aria-hidden size={16} />
                            {t("creator.tutorials")}
                        </Link>
                        <details>
                            <summary className={item + " cursor-pointer list-none"}>
                                <ShieldCheck aria-hidden size={16} />
                                {t("creator.privacyAndRights")}
                                <ChevronRight aria-hidden size={14} className="ml-auto" />
                            </summary>
                            <div className="pl-5">
                                <Link className={item} to="/privacy" onClick={go}>
                                    {legalCopy[locale].privacy}
                                </Link>
                                <Link className={item} to="/terms" onClick={go}>
                                    {legalCopy[locale].terms}
                                </Link>
                            </div>
                        </details>
                        {feedbackEnabled ? (
                            <>
                                <button type="button" className={item} onClick={() => openContact("support")}>
                                    <LifeBuoy aria-hidden size={16} />
                                    {t("creator.contactSupport")}
                                </button>
                                <button type="button" className={item} onClick={() => openContact("sales")}>
                                    <Tickets aria-hidden size={16} />
                                    {t("creator.contactSales")}
                                </button>
                            </>
                        ) : (
                            <Link className={item} to="/help#contact" onClick={go}>
                                <LifeBuoy aria-hidden size={16} />
                                {t("creator.contactSupport")}
                            </Link>
                        )}
                    </nav>
                }
            >
                <button type="button" className={className} aria-expanded={open} aria-label={t("creator.supportMenu")} title={t("creator.supportMenu")}>
                    <CircleHelp aria-hidden size={16} />
                    {!collapsed && t("creator.supportMenu")}
                </button>
            </Popover>
            {contact && (
                <Suspense fallback={null}>
                    <FeedbackModal open initialSubject={contact === "sales" ? t("creator.contactSales") : undefined} onClose={() => setContact(null)} />
                </Suspense>
            )}
        </>
    );
}
