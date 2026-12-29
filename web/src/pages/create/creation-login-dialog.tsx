import { useState } from "react";
import { useLocation } from "react-router";
import { AuthPanel } from "@/components/auth/auth-panel";
import { AppModal } from "@/components/ui/product/app-modal";
import type { AuthView } from "@/lib/auth-entry";
import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";

export function CreationLoginDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useInterfaceTranslation();
    const [view, setView] = useState<AuthView>("login");
    const [submitting, setSubmitting] = useState(false);
    const { pathname, search, hash } = useLocation();
    return (
        <AppModal open={open} onCancel={onClose} title={t("createUiLoginToCreate")} footer={null} centered width="min(440px, calc(100vw - 32px))" destroyOnHidden closable={!submitting} keyboard={!submitting} afterClose={() => setView("login")}>
            <p className="text-sm text-foreground/60">{t("createUiLoginDraftHint")}</p>
            <AuthPanel view={view} onViewChange={setView} next={pathname + search + hash} variant="dialog" onSubmittingChange={setSubmitting} onAuthenticated={onClose} />
        </AppModal>
    );
}
