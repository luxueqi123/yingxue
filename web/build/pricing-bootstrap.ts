import { resolve } from "node:path";
import { build, type Plugin } from "vite";

// Bundle only the dependency-free quote renderer. The backend strips this block
// from every route except /pricing, so other pages never download pricing styles.
export async function buildPricingBootstrap(root: string) {
    const output = await build({
        root,
        configFile: false,
        publicDir: false,
        logLevel: "error",
        resolve: { alias: { "@": resolve(root, "src") } },
        build: {
            write: false,
            lib: { entry: resolve(root, "src/pages/membership/initial-pricing-entry.ts"), formats: ["iife"], name: "InitialPricing" },
            minify: true,
            cssMinify: true,
        },
    });
    const files = (Array.isArray(output) ? output : [output]).flatMap((result) => "output" in result ? result.output : []);
    const entry = files[0];
    if (files.length !== 1 || entry?.type !== "chunk" || entry.imports.length || entry.dynamicImports.length || /<\/script/i.test(entry.code)) {
        throw new Error("Pricing startup must be a single inline script");
    }
    return `<!--pricing-bootstrap:start--><script>${entry.code}</script><!--pricing-bootstrap:end-->`;
}

export function pricingBootstrap(root: string): Plugin {
    let localApi = true;
    return {
        name: "canvas-pricing-bootstrap",
        apply: "build",
        configResolved(config) {
            localApi = (config.env.VITE_CANVAS_BACKEND_URL || "/api") === "/api";
        },
        transformIndexHtml: {
            order: "post",
            async handler(html, { bundle }) {
                if (!bundle) return;
                // The only render-blocking styles here are entry errors and fonts.
                // Keep their small, hashed URL declarations in the first response.
                html = html.replace(/<link rel="stylesheet" crossorigin href="\/(assets\/(?:entry-bootstrap|index)-[\w-]+\.css)">/g, (tag, key: string) => {
                    const css = bundle[key];
                    if (css?.type !== "asset" || typeof css.source !== "string" || css.source.length > 8192 || /<\/style/i.test(css.source)) return tag;
                    return `<style>${css.source}</style>`;
                });
                const initial = localApi ? await buildPricingBootstrap(root) : "";
                return html.replace("<!--pricing-bootstrap-->", () => initial);
            },
        },
    };
}
