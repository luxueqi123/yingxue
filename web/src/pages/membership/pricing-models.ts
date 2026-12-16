import { useMemo, useState } from "react";
import { usePublishedModelCatalog } from "@/components/layout/published-media-models";
import { useUserStore } from "@/stores/use-user-store";
import { videoDurationOptions } from "@/lib/model-capabilities";
import type { PublicChannelModel, PublicChannelModelPriceTier } from "@/services/api/logical-models";
import { exampleCost } from "./pricing-offers";

export function tierLabel(tier: PublicChannelModelPriceTier, fallback: string) {
    const selectors = Object.entries(tier.selector ?? {})
        .filter(([, value]) => value && value !== "*")
        .map(([key, value]) => (key === "videoSeconds" ? value + " s" : value));
    if (!selectors.length && tier.resolution && tier.resolution !== "*") selectors.push(tier.resolution);
    if (!tier.selector?.videoSeconds && tier.videoSeconds > 0) selectors.push(tier.videoSeconds + " s");
    return selectors.join(" · ") || fallback;
}

function priceExample(model: PublicChannelModel, tier: PublicChannelModelPriceTier, duration?: number) {
    const profile = model.capabilityConfig?.video;
    const fixedSeconds = Number(tier.selector?.videoSeconds || tier.videoSeconds) || undefined;
    const durations = fixedSeconds ? [fixedSeconds] : profile?.duration ? videoDurationOptions(profile) : [];
    const defaultSeconds = Number(profile?.duration?.default);
    const seconds = duration && durations.includes(duration) ? duration : durations.includes(defaultSeconds) ? defaultSeconds : durations[0];
    return { durations, seconds, unit: exampleCost(tier, seconds) };
}

export function usePricingScenario(enabled: boolean) {
    // Wait for a confirmed identity instead of requesting a guest quote and
    // then immediately requesting the signed-in catalog for the same page.
    const hydrated = useUserStore((state) => state.hydrated);
    const catalog = usePublishedModelCatalog(enabled && hydrated);
    const models = useMemo(
        () =>
            (catalog.data?.channels ?? []).flatMap((channel) =>
                channel.models
                    .filter((model) => model.available && (model.capability === "image" || model.capability === "video") && model.priceTiers.length)
                    .map((model) => ({ ...model, label: [model.displayName || model.modelKey, channel.displayName || channel.name].filter(Boolean).join(" · ") })),
            ),
        [catalog.data],
    );
    const preferred = useMemo(() => {
        const videos = models.filter((model) => model.capability === "video");
        const seedance = videos.find((model) => /seedance\s*2\.5/i.test(model.displayName) && model.priceTiers.some((tier) => tier.resolution?.toLowerCase() === "720p" && priceExample(model, tier, 5).unit));
        const model = seedance ?? videos.find((entry) => entry.priceTiers.some((tier) => priceExample(entry, tier).unit)) ?? models[0];
        const tier = model?.priceTiers.find((entry) => entry.resolution?.toLowerCase() === "720p" && priceExample(model, entry, 5).unit) ?? model?.priceTiers.find((entry) => priceExample(model, entry).unit) ?? model?.priceTiers[0];
        return { model, tier, duration: seedance ? 5 : undefined };
    }, [models]);
    const [selection, setSelection] = useState<{ modelId: string; tierId?: string; seconds?: number }>();
    const selectedModel = models.find((entry) => entry.id === selection?.modelId);
    const model = selectedModel ?? preferred.model;
    const tier = selectedModel ? (selectedModel.priceTiers.find((entry) => entry.id === selection?.tierId) ?? selectedModel.priceTiers[0]) : preferred.tier;
    const example = model && tier ? priceExample(model, tier, selectedModel ? selection?.seconds : preferred.duration) : null;
    return { catalog, models, model, tier, example, setSelection };
}

export type PricingScenario = ReturnType<typeof usePricingScenario>;
