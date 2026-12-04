import { useState } from "react";
import { useTranslation } from "react-i18next";

export function CreatorCommunityCard() {
    const { t } = useTranslation();
    const [imageFailed, setImageFailed] = useState(false);
    return (
        <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-border bg-surface p-5">
            <div className="min-w-36 flex-1">
                <strong className="block text-base">{t("creator.followCommunity")}</strong>
                <span className="text-sm text-muted-foreground">DramaCanvas</span>
            </div>
            {imageFailed ? (
                <div className="flex flex-wrap gap-3">
                    <a className="rounded-lg border border-border px-3 py-2 hover:bg-surface-hover" href="https://x.com/DeepSea032" rel="noreferrer">
                        X
                    </a>
                    <a className="rounded-lg border border-border px-3 py-2 hover:bg-surface-hover" href="https://github.com/echoD886" rel="noreferrer">
                        GitHub
                    </a>
                </div>
            ) : (
                <img
                    src="https://dramacanva.com/api/public/community-group/image"
                    alt="DramaCanvas 创作交流群"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    width={104}
                    height={157}
                    className="h-auto w-[104px] rounded-lg object-contain"
                    onError={() => setImageFailed(true)}
                />
            )}
        </div>
    );
}
