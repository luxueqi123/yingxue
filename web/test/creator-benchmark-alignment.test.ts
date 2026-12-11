import { describe, expect, test } from "bun:test";
import { isGuestWorkspacePath } from "../src/lib/guest-workspace";
import { heatStageBadge } from "../src/pages/workbench/creator-video-template-modal";
import { useAppearancePreferencesStore } from "../src/stores/use-appearance-preferences-store";

(globalThis as Record<string, unknown>).__APP_VERSION__ ??= "v0.0.0-test";
(globalThis as Record<string, unknown>).__APP_CHANGELOG__ ??= "";

describe("creator benchmark alignment", () => {
    test("allows guest browsing on all public creator benchmark routes", () => {
        for (const path of ["/video-templates", "/ai-video-templates", "/toolbox", "/workbench", "/mcp", "/pricing", "/referral", "/blog", "/about", "/changelog"]) {
            expect(isGuestWorkspacePath(path)).toBe(true);
        }
    });

    test("resolves sidebar active state for benchmark aliases and direct pages", async () => {
        const { workspaceNavActiveId } = await import("../src/components/layout/workspace-sidebar-nav");
        expect(workspaceNavActiveId("/ai-video-templates")).toBe("video-templates");
        expect(workspaceNavActiveId("/workbench")).toBe("toolbox");
        expect(workspaceNavActiveId("/pricing")).toBe("pricing");
        expect(workspaceNavActiveId("/membership")).toBe("pricing");
        expect(workspaceNavActiveId("/api-keys")).toBe("api-keys");
        expect(workspaceNavActiveId("/referral")).toBe("referral");
    });

    test("maps video template heat stage badges accurately", () => {
        expect(heatStageBadge("rising")).toEqual({ label: "上升期 🔥", hot: true });
        expect(heatStageBadge("peak")).toEqual({ label: "巅峰期", hot: true });
        expect(heatStageBadge("new")).toEqual({ label: "新上线" });
        expect(heatStageBadge("cooling")).toEqual({ label: "热度回落" });
        expect(heatStageBadge(undefined)).toBeNull();
    });

    test("persists navigation display toggles for guest users", () => {
        useAppearancePreferencesStore.getState().update("guest", { showNavDescriptions: false, animateNavIcons: false });
        expect(useAppearancePreferencesStore.getState().byUser.guest?.showNavDescriptions).toBe(false);
        expect(useAppearancePreferencesStore.getState().byUser.guest?.animateNavIcons).toBe(false);
    });
});
