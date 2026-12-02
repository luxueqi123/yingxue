import { describe, expect, test } from "bun:test";
import { workspaceBackTarget } from "../src/lib/workspace-navigation";
import { creatorTemplatePath, creatorWorkbenchPath, relatedVideoTemplates } from "../src/pages/workbench/creator-template-links";
import type { CreatorTool } from "../src/services/api/workbench";

function template(id: string, categories?: string[]): CreatorTool {
    return { id, name: id, subtitle: "", categoryId: "short-video", kind: "video", videoUrl: "/clip.mp4", presets: [{ id: "original", name: "Original" }], categories };
}

describe("video template navigation", () => {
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
});
