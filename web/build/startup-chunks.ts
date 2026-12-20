import type { HtmlTagDescriptor, Plugin } from "vite";

/** Keep the startup dependency graph together without pulling in lazy routes. */
export function startupChunks(): Plugin {
    const startupModules = new Set<string>();
    const entryModules = new Set<string>();
    return {
        name: "canvas-startup-chunks",
        apply: "build",
        // The entry mounts the same application for every route. Start fetching its
        // hashed assets while parsing HTML, without evaluating any lazy editor.
        transformIndexHtml: {
            order: "post",
            handler(html, { bundle }) {
                if (!bundle) return;
                const tags: HtmlTagDescriptor[] = [];
                const files = new Set<string>();
                const visit = (file: string) => {
                    const chunk = bundle[file];
                    if (files.has(file) || chunk?.type !== "chunk") return;
                    files.add(file);
                    for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
                    for (const dependency of chunk.imports) visit(dependency);
                };
                // Follow emitted static imports only. Chunk prefixes also match
                // route-specific controls and styles which are not needed here.
                for (const chunk of Object.values(bundle)) {
                    if (chunk.type === "chunk" && chunk.moduleIds.some((id) => /[\\/]src[\\/](?:main|application)\.tsx$/.test(id))) {
                        visit(chunk.fileName);
                    }
                }
                for (const file of files) {
                    const href = "/" + file;
                    if (html.includes('href="' + href + '"') || html.includes('src="' + href + '"')) continue;
                    const attrs = file.endsWith(".css")
                        ? { rel: "preload", as: "style", href, crossorigin: "" }
                        : { rel: "modulepreload", href, crossorigin: "" };
                    tags.push({ tag: "link", attrs, injectTo: "head" });
                }
                return tags;
            },
        },
        buildEnd(error) {
            if (error) return;
            const visit = (id: string, target: Set<string>) => {
                if (target.has(id)) return;
                target.add(id);
                const info = this.getModuleInfo(id);
                for (const dependency of info?.importedIds || []) visit(dependency, target);
            };
            for (const id of this.getModuleIds()) {
                if (/[\\/]src[\\/]main\.tsx$/.test(id)) visit(id, entryModules);
                if (/[\\/]src[\\/]application\.tsx$/.test(id)) visit(id, startupModules);
            }
        },
        outputOptions(options) {
            const splitting = typeof options.codeSplitting === "object" ? options.codeSplitting : {};
            return {
                ...options,
                codeSplitting: {
                    ...splitting,
                    groups: [
                        ...(splitting.groups || []),
                        {
                            name: "app-bootstrap",
                            test: (id) => startupModules.has(id) && !entryModules.has(id),
                            // Dedicated framework groups remain authoritative.
                            priority: 5,
                            minSize: 0,
                            includeDependenciesRecursively: false,
                        },
                    ],
                },
            };
        },
    };
}
