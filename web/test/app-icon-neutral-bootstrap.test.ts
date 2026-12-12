import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const readProjectFile = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

// 首页标题、描述、OG 和图标由后端按后台「站点及外观」替换（见
// backend/internal/handler/site_index.go）。静态 HTML 里的标记块有两个用途：
// 给后端提供可替换的边界，以及后端不可用时回落内置品牌。搜索引擎不执行 JS，
// 所以块内必须是真实可抓取的光栅图标，不能是空的 data URL。
describe("app icon bootstrap", () => {
    const indexHtml = readProjectFile("index.html");
    const appearanceStore = readProjectFile("src/stores/use-appearance-store.ts");

    test("index.html declares the approved branded icon without a placeholder request", () => {
        expect(indexHtml).toContain('<link rel="icon" type="image/png" href="/brand/yingxue-leaf-20261107-icon.png" />');
        expect(indexHtml).not.toContain('href="data:,"');
        expect(indexHtml).not.toContain('<link rel="icon" href="/logo.svg"');
        expect(indexHtml).toContain("<!--site-metadata:start-->");
        expect(indexHtml).toContain("<!--site-metadata:end-->");
        expect(indexHtml).toContain('<link rel="apple-touch-icon" href="/brand/yingxue-leaf-20261107-icon.png" />');
    });

    test("the static default never points at the runtime brand logo", () => {
        expect(indexHtml).not.toContain('href="/logo.svg"');
    });

    test("the appearance store keeps writing the configured brand icon", () => {
        expect(appearanceStore).toContain('link[rel~="icon"]');
        expect(appearanceStore).toContain("favicon.href = appearance.logoConfigured || appearance.darkLogoConfigured");
        expect(appearanceStore).toContain("? appearanceLogoURL(appearance, mode)");
        expect(appearanceStore).toContain('`/brand/yingxue-symbol-20261107-${mode}.svg`');
        expect(appearanceStore).toContain('favicon.removeAttribute("type")');
        expect(appearanceStore).toContain('favicon.removeAttribute("sizes")');
    });

    for (const mode of ["light", "dark"]) {
        test(`the ${mode} tab icon has a square viewport`, () => {
            const icon = readProjectFile(`public/brand/yingxue-symbol-20261107-${mode}.svg`);
            const viewport = icon.match(/viewBox="0 0 (\d+) (\d+)"/);
            expect(viewport).not.toBeNull();
            expect(Number(viewport![1])).toBeGreaterThan(0);
            expect(viewport![1]).toBe(viewport![2]);
        });
    }
});
