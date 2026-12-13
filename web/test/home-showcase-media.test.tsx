import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { CreatorShowcaseStrip } from "../src/pages/home/creator-showcase-strip";

test("the tool rail measures after layout, tracks overflow and loads only visible comparisons", async () => {
    const window = new Window({ settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
    const callbacks = new Map<Element, (visible: boolean) => void>();
    class Observer {
        constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(element: Element) {
            callbacks.set(element, (visible) => this.callback([{ isIntersecting: visible }]));
        }
        disconnect() {}
    }
    let width = 600;
    let contentWidth = 600;
    let reads = 0;
    const resize = new Map<Element, () => void>();
    class ResizeObserver {
        constructor(private callback: () => void) {}
        observe(element: Element) {
            resize.set(element, this.callback);
            if (element.matches(".home-strip-tools-rail")) {
                Object.defineProperties(element, {
                    clientWidth: { get() { reads++; return width; } },
                    scrollWidth: { get() { reads++; return contentWidth; } },
                });
            }
        }
        disconnect() { resize.clear(); }
    }
    const globals = { window, document: window.document, ResizeObserver, IntersectionObserver: Observer, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
        await act(() => root.render(<MemoryRouter><CreatorShowcaseStrip /></MemoryRouter>));
        const rail = container.querySelector(".home-strip-tools-rail")!;
        const buttons = () => Array.from(container.querySelectorAll(".home-strip-rail-btn"), button => button.getAttribute("aria-label"));
        expect(reads).toBe(0);
        await act(() => resize.get(rail)!());
        expect(buttons()).toEqual([]);
        contentWidth = 900;
        await act(() => resize.get(rail.firstElementChild!)!());
        expect(buttons()).toEqual(["向右翻页工具橱窗"]);
        await act(() => {
            rail.scrollLeft = 300;
            rail.dispatchEvent(new window.Event("scroll"));
        });
        expect(buttons()).toEqual(["向左翻页工具橱窗"]);
        width = 400;
        await act(() => resize.get(rail)!());
        expect(buttons()).toEqual(["向左翻页工具橱窗", "向右翻页工具橱窗"]);
        const thumb = container.querySelector('a[href="/ecommerce"] .home-strip-thumb')!;
        expect(callbacks.has(thumb)).toBe(true);
        await act(() => callbacks.get(thumb)!(false));
        expect(container.querySelectorAll("img")).toHaveLength(0);
        await act(() => callbacks.get(thumb)!(true));
        expect(Array.from(container.querySelectorAll("img"), (img) => img.getAttribute("src"))).toEqual([
            "/showcase/entry/hq-v2/haier.webp",
            "/showcase/entry/web-v1/haier.webp",
        ]);
    } finally {
        await act(() => root.unmount());
        window.close();
        for (const key of Object.keys(globals)) {
            if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});
