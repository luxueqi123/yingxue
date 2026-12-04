import { useTranslation } from "react-i18next";
import communityQr from "@/assets/yingxue-community-qr.png";
import { useAppearanceStore } from "@/stores/use-appearance-store";

export function CreatorCommunityCard() {
    const { t } = useTranslation();
    const brand = useAppearanceStore((state) => state.appearance.brandName);
    return (
        <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-border bg-surface p-5">
            <div className="min-w-36 flex-1">
                <strong className="block text-base">{t("creator.followCommunity")}</strong>
                <span className="text-sm text-muted-foreground">{brand}</span>
            </div>
            <a href={communityQr} target="_blank" rel="noreferrer" className="block w-full max-w-[240px] rounded-lg">
                <img src={communityQr} alt={t("creator.communityQr", { brand })} width={360} height={544} className="h-auto w-full rounded-lg" />
            </a>
        </div>
    );
}
