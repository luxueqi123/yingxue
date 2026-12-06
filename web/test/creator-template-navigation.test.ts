import { describe, expect, test } from "bun:test";
import { authDialogLanding, authPageURL } from "../src/lib/auth-entry";
import { workspaceBackTarget } from "../src/lib/workspace-navigation";
import { creatorTemplatePath, creatorWorkbenchPath, relatedVideoTemplates } from "../src/pages/workbench/creator-template-links";
import type { CreatorTool } from "../src/services/api/workbench";
import { matchingTemplates, rankedTemplates, videoTemplateDirectory } from "../src/pages/workbench/creator-video-directory";

function template(id: string, categories?: string[]): CreatorTool {
    return { id, name: id, subtitle: "", categoryId: "short-video", kind: "video", videoUrl: "/clip.mp4", presets: [{ id: "original", name: "Original" }], categories };
}

describe("video template navigation", () => {
    test("published videos retain true chart positions and source artwork; filtered results can match a translated category", () => {
        const a = { ...template("a", ["dance"]), sourceSlug: "first", coverUrl: "/clip.jpg", ranks: { hot: 1 } };
        const b = { ...template("b", ["pet"]), sourceSlug: "second", plays: 8, ranks: { hot: 2 } };
        const rows = videoTemplateDirectory([a, b, template("native")], {
            hot: ["unpublished", "second", "first"],
            new: ["first"],
            hotPeriod: "all",
            checkedAt: "",
            templates: { first: { coverUrl: "/directory.jpg", title: "Dance trend", plays: 0 } },
        });
        expect(rankedTemplates(rows, "hot").map((row) => [row.tool.id, row.ranks.hot, row.plays])).toEqual([
            ["b", 2, 8],
            ["a", 3, 0],
        ]);
        expect(rankedTemplates(rows, "new").map((row) => row.cover)).toEqual(["/directory.jpg"]);
        expect(matchingTemplates(rows, "dance", "舞蹈 trend", (c) => (c === "dance" ? "舞蹈" : c)).map((row) => row.tool.id)).toEqual(["a"]);
        expect(videoTemplateDirectory([b])[0].ranks.hot).toBe(2);
    });
    test("time filters use the publication date in the selected calendar period", () => {
        const today = Date.parse("2026-12-03T11:00:00Z");
        const rows = videoTemplateDirectory(
            [
                ["nov", "2026-11-29"],
                ["mon", "2026-11-30"],
                ["today", "2026-12-03"],
            ].map(([id, publishedAt]) => ({ ...template(id), publishedAt })),
        );
        const ids = (period: string) => matchingTemplates(rows, "", "", (k) => k, period, today).map((row) => row.tool.id);
        expect(ids("week")).toEqual(["mon", "today"]);
        expect(ids("month")).toEqual(["today"]);
        expect(ids("today")).toEqual(["today"]);
    });
    test("opens the selected template, preset and exact reference clip in the workbench", () => {
        const item = template("video-a");
        expect(creatorTemplatePath(item.id, "first preset")).toBe("/video-templates/video-a?preset=first+preset");
        const url = new URL(creatorWorkbenchPath(item, "first preset", "clip-b"), "https://example.com");
        expect(url.pathname).toBe("/toolbox/video");
        expect(Object.fromEntries(url.searchParams)).toEqual({ tool: "video-a", preset: "first preset", remix: "1", clip: "clip-b" });
        expect(creatorWorkbenchPath(item)).toBe("/toolbox/video?tool=video-a&remix=1");
        expect(workspaceBackTarget({ returnTo: "/video-templates/video-a?clip=clip-b", returnState: { listSearch: "category=pet" } }, "/")).toEqual({
            to: "/video-templates/video-a?clip=clip-b",
            state: { listSearch: "category=pet" },
        });
    });

    test("ranks shared published categories without substituting the generic tool category", () => {
        const current = template("current", ["pet", "prank"]);
        const matches = [current, template("unrelated", ["dance"]), template("one", ["pet"]), template("two", ["prank", "pet"]), template("without-tags")];
        expect(relatedVideoTemplates(current, matches).map((item) => item.id)).toEqual(["two", "one"]);
        expect(relatedVideoTemplates(template("native"), matches)).toEqual([]);
    });

    test("guest remix login keeps the selected template, preset and clip", () => {
        const path = creatorTemplatePath("video-a", "first preset", "clip-b");
        const login = new URL(authPageURL("login", path), "https://example.com");
        expect(login.pathname).toBe("/login");
        expect(login.searchParams.get("next")).toBe("/video-templates/video-a?preset=first+preset&clip=clip-b");
        expect(authDialogLanding(login.searchParams.get("next")!)).toBe(path);
    });
});
