import { Alert, Button, InputNumber, Spin } from "antd";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatCredits } from "@/constant/credits";
import type { ModelCapabilityConfig } from "@/lib/model-capabilities";
import type { PublicChannelModel } from "@/services/api/logical-models";
import { tierLabel, usePricingScenario, type PricingScenario } from "./pricing-models";

function ModelInputs({ model }: { model: PublicChannelModel }) {
    const { t } = useTranslation();
    const config = model.capabilityConfig as ModelCapabilityConfig | undefined;
    const video = model.capability === "video" ? config?.video : undefined;
    const image = model.capability === "image" ? config?.image : undefined;
    const limits = [
        ["creator.image", video?.references?.maxImages ?? image?.references?.maxImages],
        ["creator.video", video?.references?.maxVideos],
        ["creator.modelAudio", video?.references?.maxAudios],
    ] as const;
    const ratios = video?.ratios ?? (image?.size?.parameter === "aspect_ratio" ? image.size.values : []);
    const values = [ratios.join(" / "), ...limits.map(([media, count]) => (count && count > 0 ? t("creator.modelInputLimit", { media: t(media), count }) : ""))].filter(Boolean);
    return <>{values.join(" · ") || "—"}</>;
}

export default function PricingReference({ initialCredits }: { initialCredits: number }) {
    const anchor = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!anchor.current) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "250px" },
        );
        observer.observe(anchor.current);
        return () => observer.disconnect();
    }, []);
    const scenario = usePricingScenario(visible);
    return (
        <div ref={anchor}>
            <PricingReferencePanel initialCredits={initialCredits} scenario={scenario} />
        </div>
    );
}

export function PricingReferencePanel({ initialCredits, scenario }: { initialCredits: number; scenario: PricingScenario }) {
    const { t } = useTranslation();
    const { catalog, models, model, tier, example, setSelection } = scenario;
    const [budget, setBudget] = useState<number | null>();
    const [showInputs, setShowInputs] = useState(false);
    const credits = budget === undefined ? initialCredits : budget;
    const unit = example?.unit;
    const genericTier = t("creator.specification");
    return (
        <section className="pricing-reference">
            <h2>{t("creator.calculator")}</h2>
            {catalog.isError ? (
                <Alert type="error" title={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>{t("common.retry")}</Button>} />
            ) : catalog.isPending ? (
                <Spin />
            ) : !model || !tier || !example ? (
                <p>{t("creator.noModels")}</p>
            ) : (
                <>
                    <div className="pricing-reference-fields">
                        <label>
                            {t("creator.exampleModel")}
                            <select value={model.id} onChange={(e) => setSelection({ modelId: e.target.value })}>
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {t("creator.specification")}
                            <select value={tier.id} onChange={(e) => setSelection({ modelId: model.id, tierId: e.target.value })}>
                                {model.priceTiers.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {tierLabel(p, genericTier)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {model.capability === "video" && example.durations.length > 0 && (
                            <label>
                                {t("creator.duration")}
                                <select value={example.seconds} onChange={(e) => setSelection({ modelId: model.id, tierId: tier.id, seconds: Number(e.target.value) })}>
                                    {example.durations.map((n) => (
                                        <option key={n} value={n}>
                                            {n} s
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                        <label>
                            {t("creator.budgetCredits")}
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
                                        <th>{t("creator.budgetCredits")}</th>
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
                    <details onToggle={(event) => setShowInputs(event.currentTarget.open)}>
                        <summary>{t("creator.modelInputExamples")}</summary>
                        {showInputs && (
                            <div className="pricing-table-scroll">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{t("creator.exampleModel")}</th>
                                            <th>{t("creator.specification")}</th>
                                            <th>{t("creator.modelInputSettings")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {models.map((model) => (
                                            <tr key={model.id}>
                                                <th>{model.label}</th>
                                                <td>{[...new Set(model.priceTiers.map((tier) => tierLabel(tier, genericTier)))].join(" / ")}</td>
                                                <td>
                                                    <ModelInputs model={model} />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </details>
                </>
            )}
        </section>
    );
}
