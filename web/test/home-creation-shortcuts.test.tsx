import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Preset } from "@/constant/creation-presets";
import { HomeCreationShortcuts } from "../src/pages/create/creation-workspace-empty";

test("个人首页只用插画快捷入口，独立创作页保留工作室主题", () => {
    const page = readFileSync(new URL("../src/pages/create/index.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/embedded && !focused && !workspaceTeamId && \(\s*<HomeCreationShortcuts\s/);
    expect(page).not.toMatch(/studio=\{embedded\}/);
    expect(page).toMatch(/<CreationEmptySuggest\s+studio=\{studioHome\}/);
});

test("首页四张快捷卡只填入预设或打开对应选择器，忙碌时不触发动作", async () => {
    const dom = new Window({ url: "https://canvas.example/" });
    const originals = new Map<string, PropertyDescriptor | undefined>();
    for (const [key, value] of Object.entries({ window: dom, document: dom.document, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
        originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
        Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    try {
        const events: (Preset | string)[] = [];
        const render = (disabled: boolean) => <HomeCreationShortcuts disabled={disabled} onPick={(item) => events.push(item)} onOpenLibrary={() => events.push("library")} onOpenSkills={() => events.push("skills")} />;
        await act(() => root.render(render(false)));
        const cards = Array.from(document.querySelectorAll<HTMLButtonElement>(".creation-empty-suggest.is-illustrated button.suggest-card"));
        expect(cards.map((card) => card.textContent)).toEqual(["生成第一个镜头", "从参考图开始", "续写故事", "引用技能增强"]);
        expect(document.querySelector(".studio-tools, .creation-studio-bento, video")).toBeNull();
        for (const card of cards) {
            expect(card.type).toBe("button");
            expect(card.querySelector("img")?.getAttribute("src")).toStartWith("/showcase/");
            await act(() => card.click());
        }
        expect(events).toEqual([{ mode: "video", prompt: expect.stringContaining("雨夜天台"), title: "生成第一个镜头" }, "library", { mode: "text", prompt: expect.stringContaining("续写一个短剧故事"), title: "续写故事" }, "skills"]);
        await act(() => root.render(render(true)));
        for (const card of cards) {
            expect(card.disabled).toBe(true);
            await act(() => card.click());
        }
        expect(events).toHaveLength(4);
    } finally {
        await act(() => root.unmount());
        await dom.happyDOM.abort();
        for (const [key, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});
