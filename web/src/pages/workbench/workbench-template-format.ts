import { videoDurationOptions, type VideoCapabilityConfig } from "@/lib/model-capabilities";
import type { WorkbenchTemplateReference } from "@/services/api/workbench";
import { aspectRatioOf } from "./workbench-batches";

type VideoFormat = { seconds?: string; ratio?: string };

export function templateVideoFormat(profile: VideoCapabilityConfig, clip?: Omit<WorkbenchTemplateReference, "resourceId">, manual?: VideoFormat): VideoFormat {
    const format: VideoFormat = {};
    if (profile.durationSupported !== false) {
        const choices = videoDurationOptions(profile);
        if (manual?.seconds && choices.includes(Number(manual.seconds))) {
            format.seconds = manual.seconds;
        } else if (clip?.durationMs && clip.durationMs > 0) {
            const target = clip.durationMs / 1000;
            let closest: number | undefined;
            let bestDistance = Infinity;
            for (const seconds of choices) {
                if (seconds <= 0) continue;
                const distance = Math.abs(seconds - target);
                if (distance < bestDistance || (distance === bestDistance && closest !== undefined && seconds < closest)) {
                    closest = seconds;
                    bestDistance = distance;
                }
            }
            if (closest !== undefined) format.seconds = String(closest);
        }
    }
    if (manual?.ratio && profile.ratios.includes(manual.ratio)) {
        format.ratio = manual.ratio;
    } else if (clip?.width && clip.width > 0 && clip.height && clip.height > 0) {
        const target = clip.width / clip.height;
        let bestDistance = Infinity;
        for (const ratio of profile.ratios) {
            const value = aspectRatioOf(ratio);
            if (!value) continue;
            const distance = Math.max(value, target) / Math.min(value, target);
            if (distance < bestDistance) {
                format.ratio = ratio;
                bestDistance = distance;
            }
        }
    }
    return format;
}
