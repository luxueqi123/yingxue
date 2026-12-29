import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = (path: string) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const hall = source("pages/inspirations/inspirations.css");
const works = source("components/production/inspiration-gallery.css");

// 两个懒加载模块会同时挂在 /create 上，离开路由后样式也仍然存在。
test("灵感大厅的网格、卡片和弹窗样式不覆盖映雪精选创作", () => {
    const classes = (css: string) => new Set(css.match(/\.inspiration-[\w-]+/g));
    const workClasses = classes(works);
    expect(workClasses.has(".inspiration-gallery")).toBe(true);
    expect(workClasses.has(".inspiration-card")).toBe(true);
    expect([...classes(hall)].filter((name) => workClasses.has(name))).toEqual([]);
    expect(works).toMatch(/\.inspiration-gallery\s*\{\s*display:\s*flex/);
    expect(hall).toMatch(/\.inspiration-hall-grid\s*\{\s*display:\s*grid/);
});

test("灵感大厅在普通与工作室主题下使用独立的布局选择器", () => {
    const page = source("pages/inspirations/index.tsx");
    const studio = source("themes/clear-studio/home.css");
    for (const name of ["inspiration-hall-grid", "inspiration-hall-card"]) {
        expect(page).toContain('className="' + name + '"');
        expect(hall).toContain("." + name);
        expect(studio).toContain("." + name);
    }
    expect(source("themes/longying-ink/library.css")).toContain(".inspiration-hall-card");
    expect(source("pages/inspirations/inspiration-detail-modal.tsx")).toContain("inspiration-hall-detail-actions");
});
