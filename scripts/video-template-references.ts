import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isCasePublic } from "../web/src/lib/case-publication-policy";
import { resolveProductionCover, resolveProductionMedia } from "../web/src/lib/cleaned-case-media";
import type { ProductionItem } from "../web/src/services/production-library";

// A workbench template may reuse a published film only while its approved rendition matches.
const sources = [
    ["serum-drop-demo","case-0c08587e4f8144aabdbac9761189aab0"],
    ["product-hero-motion","case-911241862b984510a78ba0de6be590e2"],
    ["drama-single-dialogue","case-0ba4270c12d0449cac8c0ca972910ed2"],
];
const catalog = JSON.parse(readFileSync(new URL("../web/src/assets/published-catalog-featured-200.json",import.meta.url),"utf8")) as {items:ProductionItem[]};
const refs = sources.flatMap(([key, id]) => {
    const item = catalog.items.find((x) => x.id === id && x.kind === "case");
    if (!item) throw new Error(`案例缺失 ${id}`);
    const path = resolveProductionMedia(item).local;
    if (!item.available || !isCasePublic(item) || !path || !item.localMediaInfo) return [];
    if (!path.startsWith("/production-library/case-media/")) throw new Error(`成片路径无效 ${id}`);
    const siteCover = `/production-library/yingxue-covers/v2/${item.id}.webp`;
    const cover = resolveProductionCover(item).local || (existsSync(new URL("../web/public" + siteCover, import.meta.url)) ? siteCover : "");
    return [{key, path, author:item.author, sha256:item.localMediaInfo.sha256, bytes:item.localMediaInfo.bytes, durationMs:Math.round(item.localMediaInfo.durationSeconds*1000), cover}];
});
const output = new URL("../backend/internal/workbench/seed/video-template-references.json",import.meta.url);
const json = JSON.stringify(refs,null,2)+"\n";
if (process.argv.includes("--check")) {
    if (readFileSync(output,"utf8").replaceAll("\r\n","\n") !== json) throw new Error("请重新生成视频模板参考清单");
} else writeFileSync(output,json);
