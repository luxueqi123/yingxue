import { expect, test } from "bun:test";
import { defaultModelCapabilityConfig } from "../src/lib/model-capabilities";
import { templateVideoFormat } from "../src/pages/workbench/workbench-template-format";

test("同款按模型步长匹配实际时长和画幅，等距时选较短的时长", () => {
    const profile = defaultModelCapabilityConfig("newapi-channel-2").video!;
    profile.duration = { selection: "range", min: 3, max: 11, step: 2, default: 5 };
    profile.ratios = ["auto", "16:9", "4:3", "9:16"];
    expect(templateVideoFormat(profile, { durationMs: 8000, width: 720, height: 1280 })).toEqual({ seconds: "7", ratio: "9:16" });
    expect(templateVideoFormat(profile, { durationMs: 54000, width: 1600, height: 1200 })).toEqual({ seconds: "11", ratio: "4:3" });
});

test("原生模板缺元数据时保留配置，已选规格优先，切换模型时仅沿用支持的值", () => {
    const profile = defaultModelCapabilityConfig("newapi-channel-2").video!;
    profile.duration = { selection: "enum", values: [-1, 15, 5], default: 5 };
    profile.ratios = ["auto", "16:9", "9:16"];
    expect(templateVideoFormat(profile, {})).toEqual({});
    expect(templateVideoFormat(profile, { width: 720 })).toEqual({});
    expect(templateVideoFormat(profile, { durationMs: 10000 })).toEqual({ seconds: "5" });
    const clip = { durationMs: 13999, width: 720, height: 1280 };
    expect(templateVideoFormat(profile, clip, { seconds: "5", ratio: "16:9" })).toEqual({ seconds: "5", ratio: "16:9" });
    expect(templateVideoFormat(profile, clip, { seconds: "10", ratio: "1:1" })).toEqual({ seconds: "15", ratio: "9:16" });
    profile.durationSupported = false;
    profile.ratios = [];
    expect(templateVideoFormat(profile, clip)).toEqual({});
});
