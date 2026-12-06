import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AppChangelogHistory } from "@/components/layout/app-changelog-history";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { useAppearanceStore } from "@/stores/use-appearance-store";

export default function ChangelogPage() {
    const { t } = useTranslation();
    const brand = useAppearanceStore((state) => state.appearance.brandName);
    const title = t("layoutExtrasUi.changelog");
    useEffect(() => {
        const previous = document.title;
        document.title = `${title} · ${brand}`;
        return () => {
            document.title = previous;
        };
    }, [brand, title]);

    return (
        <WorkspacePage>
            <div className="app-changelog-archive">
                <h1>{title}</h1>
                <AppChangelogHistory />
            </div>
        </WorkspacePage>
    );
}
