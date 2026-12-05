import type { PublicChannelModel } from "@/services/api/logical-models";

type MediaCapability = "video" | "image";
type PublishedModel = Pick<PublicChannelModel, "modelKey" | "displayName" | "capability" | "available">;
type Series = {
    name: string;
    variants: readonly (readonly [version: string, identifier: RegExp])[];
};

const series: Record<MediaCapability, readonly Series[]> = {
    video: [
        {
            name: "Seedance",
            variants: [
                ["2.0", /(?:seedance|artdance|sd)\s*2(?:\.0|-pro)/i],
                ["2.5", /(?:seedance|artdance|sd|dreamina-)\s*2\.5/i],
            ],
        },
        { name: "Kling", variants: [["3.0", /(?:kling|可灵|可靈)[\s_-]*3\.0/i]] },
        { name: "MiniMax H3（海螺）", variants: [["", /minimax[\s_-]*h3|\bH3\s/i]] },
        { name: "Wan", variants: [["3.0", /wan[\s_-]*3\.0/i]] },
        { name: "Veo", variants: [["3.1", /veo[\s_-]*3\.1/i]] },
        { name: "Sora", variants: [["2", /sora[\s_-]*2(?:\b|$)/i]] },
        { name: "Grok Imagine Video", variants: [["1.5", /grok[\s_-]+imagine[\s_-]+video[\s_-]*1\.5/i]] },
    ],
    image: [
        {
            name: "GPT Image",
            variants: [
                ["2", /gpt[\s_-]*image[\s_-]*2(?![.\d])/i],
                ["2.5", /gpt[\s_-]*image[\s_-]*2\.5/i],
                ["2.6", /gpt[\s_-]*image[\s_-]*2\.6/i],
            ],
        },
        { name: "Nano Banana", variants: [["", /nano[\s_-]*banana|gemini-3\.1-flash-image/i]] },
        { name: "Midjourney", variants: [["V7", /midjourney[\s_-]*v?7\b/i]] },
        { name: "Grok Imagine Image", variants: [["2.0", /grok[\s_-]+imagine[\s_-]+image[\s_-]*2\.0/i]] },
    ],
};

// The public page describes model series. The workbench and calculator still use the original offers.
export function publishedMediaSeries(models: readonly PublishedModel[], capability: MediaCapability) {
    const identifiers = models.filter((model) => model.available && model.capability === capability).map((model) => `${model.modelKey} ${model.displayName}`);
    return series[capability].flatMap(({ name, variants }) => {
        const available = variants.filter(([, matches]) => identifiers.some((identifier) => matches.test(identifier)));
        if (!available.length) return [];
        const versions = available.map(([version]) => version).filter(Boolean);
        return [{ name, versions }];
    });
}
