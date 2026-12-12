import { beforeEach, describe, expect, mock, test } from "bun:test";

const loaded: string[] = [];
mock.module("@/pages/create", () => { loaded.push("create"); return { default: () => null }; });
mock.module("@/pages/home", () => { loaded.push("home"); return { default: () => null }; });
mock.module("@/pages/projects/detail", () => { loaded.push("projectDetail"); return { default: () => null }; });
mock.module("@/pages/guide", () => { loaded.push("guide"); return { default: () => null }; });
mock.module("@/pages/workbench/creator-video-templates", () => { loaded.push("templates"); return { default: () => null }; });
mock.module("@/pages/workbench/creator-template-detail", () => { loaded.push("detail"); return { default: () => null }; });
mock.module("@/pages/workbench/creator-catalog", () => { loaded.push("tools"); return { default: () => null }; });
mock.module("@/pages/workbench/creator-catalog-query", () => ({
    startVideoTemplateCatalog: () => loaded.push("templateData"),
    startContentToolboxCatalog: () => loaded.push("toolData"),
}));
const { preloadWorkspaceRoute } = await import("../src/lib/workspace-route-modules");
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
beforeEach(() => { loaded.length = 0; });

describe("工作区预加载边界", () => {
    test("认证页面不请求工作区页面", async () => {
        for (const path of ["/login", "/register"]) preloadWorkspaceRoute(path);
        await settle();
        expect(loaded).toEqual([]);
    });
    test("明确进入创作大厅仍加载原模块", async () => {
        for (const path of ["", "/", "/home"]) preloadWorkspaceRoute(path);
        await settle();
        expect(loaded).toContain("home");
        expect(loaded).not.toContain("create");
    });
    test("项目深链仍预加载项目详情", async () => {
        preloadWorkspaceRoute("/projects/example/storyboard");
        await settle();
        expect(loaded).toContain("projectDetail");
        expect(loaded).not.toContain("create");
    });
    test("侧栏文章与帮助只加载相同的图文模块", async () => {
        for (const path of ["/blog/a", "/help#refund", "/about"]) preloadWorkspaceRoute(path);
        await settle();
        expect(loaded).toEqual(["guide"]);
    });
    test("预加载视频模板及数据，详情不会额外下载列表或工具箱", async () => {
        preloadWorkspaceRoute("/ai-video-templates/example?source=hot");
        await settle();
        expect(loaded.sort()).toEqual(["detail", "templateData"]);
        loaded.length = 0;
        preloadWorkspaceRoute("/video-templates?chart=new");
        await settle();
        expect(loaded.sort()).toEqual(["templateData", "templates"]);
    });
    test("内容工具箱只预取自己的目录", async () => {
        preloadWorkspaceRoute("/toolbox");
        await settle();
        expect(loaded.sort()).toEqual(["toolData", "tools"]);
    });
});
