import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { CreatorShowcaseStrip } from "../src/pages/home/creator-showcase-strip";

test("the tool rail loads both comparison sources only when their thumbnail enters view", async () => {
    const window = new Window({ settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
    const callbacks = new Map<Element, (visible: boolean) => void>();
    class Observer {
        constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(element: Element) {
            callbacks.set(element, (visible) => this.callback([{ isIntersecting: visible }]));
        }
        disconnect() {}
    }
    const globals = { window, document: window.document, ResizeObserver: window.ResizeObserver, IntersectionObserver: Observer, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
        await act(() => root.render(<MemoryRouter><CreatorShowcaseStrip /></MemoryRouter>));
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
