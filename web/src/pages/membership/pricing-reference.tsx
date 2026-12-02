import { useQuery } from "@tanstack/react-query";
import { Alert, Button, InputNumber, Spin } from "antd";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatCredits } from "@/constant/credits";
import { videoDurationOptions } from "@/lib/model-capabilities";
import { getModelCatalog, type PublicChannelModelPriceTier } from "@/services/api/logical-models";
import { useUserStore } from "@/stores/use-user-store";
import { exampleCost } from "./pricing-offers";

function tierLabel(tier: PublicChannelModelPriceTier, fallback: string) {
    const selectors = Object.entries(tier.selector ?? {})
        .filter(([, v]) => v && v !== "*")
        .map(([k, v]) => (k === "videoSeconds" ? v + " s" : v));
    if (!selectors.length && tier.resolution && tier.resolution !== "*") selectors.push(tier.resolution);
    if (!tier.selector?.videoSeconds && tier.videoSeconds > 0) selectors.push(tier.videoSeconds + " s");
    return selectors.join(" · ") || fallback;
}

export default function PricingReference({ initialCredits }: { initialCredits: number }) {
    const { t } = useTranslation();
    const userId = useUserStore((s) => s.user?.id);
    const section = useRef<HTMLElement>(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!section.current) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "250px" },
        );
        observer.observe(section.current);
        return () => observer.disconnect();
    }, []);
    const catalog = useQuery({ queryKey: ["pricing-model-catalog", userId || "guest"], queryFn: getModelCatalog, enabled: visible, staleTime: 60_000 });
    const models = (catalog.data?.channels ?? []).flatMap((ch) =>
        ch.models.filter((m) => m.available && (m.capability === "image" || m.capability === "video") && m.priceTiers.length).map((m) => ({ ...m, label: [m.displayName || m.modelKey, ch.displayName || ch.name].filter(Boolean).join(" · ") })),
    );
    const [modelId, setModelId] = useState("");
    const [tierId, setTierId] = useState("");
    const [duration, setDuration] = useState<number>();
    const [budget, setBudget] = useState<number | null>();
    const model = models.find((m) => m.id === modelId) ?? models[0];
    const tier = model?.priceTiers.find((p) => p.id === tierId) ?? model?.priceTiers[0];
    const profile = model?.capabilityConfig?.video;
    const fixedSeconds = Number(tier?.selector?.videoSeconds || tier?.videoSeconds) || undefined;
    const durations = fixedSeconds ? [fixedSeconds] : profile?.duration ? videoDurationOptions(profile) : [];
    const seconds = duration && durations.includes(duration) ? duration : durations.includes(profile?.duration?.default) ? Number(profile.duration.default) : durations[0];
    const credits = budget === undefined ? initialCredits : budget;
    const unit = tier ? exampleCost(tier, seconds) : undefined;
    const genericTier = t("creator.specification");
    return (
        <section className="pricing-reference" ref={section}>
            <h2>{t("creator.calculator")}</h2>
            {catalog.isError ? (
                <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
            ) : catalog.isPending ? (
                <Spin />
            ) : !model || !tier ? (
                <p>{t("creator.noModels")}</p>
            ) : (
                <>
                    <div className="pricing-reference-fields">
                        <label>
                            {t("creator.exampleModel")}
                            <select
                                value={model.id}
                                onChange={(e) => {
                                    setModelId(e.target.value);
                                    setTierId("");
                                    setDuration(undefined);
                                }}
                            >
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {t("creator.specification")}
                            <select value={tier.id} onChange={(e) => setTierId(e.target.value)}>
                                {model.priceTiers.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {tierLabel(p, genericTier)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {model.capability === "video" && durations.length > 0 && (
                            <label>
                                {t("creator.duration")}
                                <select value={seconds} onChange={(e) => setDuration(Number(e.target.value))}>
                                    {durations.map((n) => (
                                        <option key={n} value={n}>
                                            {n} s
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                        <label>
                            {t("creator.creditAmount")}
                            <InputNumber value={credits} min={0} precision={0} onChange={setBudget} />
                        </label>
                    </div>
                    <p aria-live="polite">
                        {unit ? (
                            <>
                                {t("creator.modelUnit", { amount: formatCredits(unit) })}
                                {credits !== null && credits >= 0 && (
                                    <>
                                        {" "}
                                        · <strong>{t("creator.resultEstimate", { count: Math.floor((credits * 1_000_000) / unit) })}</strong>
                                    </>
                                )}
                            </>
                        ) : (
                            t("creator.usagePricing")
                        )}
                    </p>
                    <details>
                        <summary>{t("creator.modelReference")}</summary>
                        <div className="pricing-table-scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th>{t("creator.exampleModel")}</th>
                                        <th>{t("creator.specification")}</th>
                                        <th>{t("creator.creditAmount")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {models.map((m) => (
                                        <tr key={m.id}>
                                            <th>{m.label}</th>
                                            <td>{[...new Set(m.priceTiers.map((p) => tierLabel(p, genericTier)))].join(" / ")}</td>
                                            <td>{m.priceLabel || t("creator.usagePricing")}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                </>
            )}
        </section>
    );
}
