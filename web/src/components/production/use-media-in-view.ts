import { useCallback, useState } from "react";

// Native lazy loading can fetch several screens ahead, even inside a clipped rail.
export function useMediaInView(defer = true) {
    const [seen, setSeen] = useState(false);
    const observe = useCallback(
        (element: HTMLElement | null) => {
            if (!element || seen || !defer) return;
            const observer = new IntersectionObserver((entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                observer.disconnect();
                setSeen(true);
            });
            observer.observe(element);
            return () => observer.disconnect();
        },
        [seen, defer],
    );
    return [observe, seen || !defer] as const;
}
