import { expect, test } from "bun:test";
import { publishedMediaSeries } from "../src/lib/published-media-series";

test("the video display groups channel variants into model series in reference order", () => {
    const videoKeys = [
        ["wan3.0-video", "Wan 3.0 · 30秒档 (968)"],
        ["minimax_h3_lightx2v_v5", "H3 多图参考生视频"],
        ["Artdance 2.5-480p", "Seedance 2.5 · 480P · 按秒"],
        ["yx-yuxibox-sd20-vt", "seedance2.0-yx-vt"],
        ["sd2.5-c2", "Seedance 2.5"],
    ];
    const models = videoKeys.map(([modelKey, displayName]) => ({ modelKey, displayName, capability: "video", available: true }));
    expect(publishedMediaSeries(models, "video")).toEqual([
        { name: "Seedance", versions: ["2.0", "2.5"] },
        { name: "MiniMax H3（海螺）", versions: [] },
        { name: "Wan", versions: ["3.0"] },
    ]);
});

test("the image display lists only available versions and combines Nano Banana endpoints", () => {
    const models = [
        { modelKey: "gpt-image-2.5", displayName: "GPT Image", capability: "image", available: true },
        { modelKey: "gpt-image-2.6", displayName: "GPT Image", capability: "image", available: false },
        { modelKey: "nano-banana-pro", displayName: "Nano Banana", capability: "image", available: true },
        { modelKey: "gemini-3.1-flash-image", displayName: "gemini-3.1-flash-image", capability: "image", available: true },
    ];
    expect(publishedMediaSeries(models, "image")).toEqual([
        { name: "GPT Image", versions: ["2.5"] },
        { name: "Nano Banana", versions: [] },
    ]);
    expect(publishedMediaSeries(models, "video")).toEqual([]);
});
