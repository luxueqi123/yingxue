import { expect, test } from "bun:test";
import { clampAgentLauncherPosition, resolveAgentLauncherAvatarHeight } from "../src/lib/canvas/agent-launcher-position";

test("all configured avatar sizes remain distinct on desktop canvases", () => {
    for (const width of [1280, 1912]) {
        expect([120, 220, 360].map((height) => resolveAgentLauncherAvatarHeight(height, 0.75, { width, height: 900 }, true))).toEqual([120, 220, 360]);
    }
});

test("narrow screens and non-canvas pages reserve space for controls", () => {
    expect(resolveAgentLauncherAvatarHeight(360, 0.75, { width: 390, height: 844 }, true)).toBe(120);
    expect(resolveAgentLauncherAvatarHeight(360, 0.75, { width: 1280, height: 900 }, false)).toBe(120);
    expect(resolveAgentLauncherAvatarHeight(96, 0.75, { width: 390, height: 844 }, true)).toBe(96);
});

test("viewport limits preserve the avatar ratio and keep resized launchers reachable", () => {
    const viewport = { width: 320, height: 240 };
    const height = resolveAgentLauncherAvatarHeight(360, 2.5, viewport, true);
    expect(height).toBe(112);
    const size = { width: height * 2.5, height };
    const position = clampAgentLauncherPosition({ right: 250, bottom: 200 }, viewport, size);
    expect(position.right).toBeGreaterThanOrEqual(0);
    expect(position.bottom).toBeGreaterThanOrEqual(0);
    expect(position.right + size.width).toBeLessThanOrEqual(viewport.width);
    expect(position.bottom + size.height).toBeLessThanOrEqual(viewport.height);
});
