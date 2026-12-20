import { resolve } from "node:path";
import type { ChunkingContext } from "rolldown";

const signedInServices = [
    "src/components/layout/client-root-init.tsx",
    "src/components/layout/generation-success-notifier.tsx",
];

function staticModules(webDir: string, roots: string[], context: ChunkingContext) {
    const modules = new Set<string>();
    const visit = (id: string) => {
        if (modules.has(id)) return;
        const info = context.getModuleInfo(id);
        if (!info) return;
        modules.add(id);
        for (const dependency of info.importedIds) visit(dependency);
    };
    for (const root of roots) visit(resolve(webDir, root).replace(/\\/g, "/"));
    return modules;
}

function sharedStaticModules(modules: Set<string>, root: string, context: ChunkingContext) {
    const shared = new Set<string>();
    const visit = (id: string) => {
        if (id === root || !modules.has(id) || shared.has(id)) return;
        shared.add(id);
        for (const dependency of context.getModuleInfo(id)?.importedIds || []) visit(dependency);
    };
    for (const id of modules) {
        if (id === root) continue;
        const info = context.getModuleInfo(id);
        if (info && (info.dynamicImporters.length || info.importers.some(importer => !modules.has(importer)))) visit(id);
    }
    return shared;
}

/** Merge the existing static startup graph without pulling in lazy editors. */
export function workspaceStartupChunks(webDir: string) {
    const preloadModule = resolve(webDir, "src/lib/module-preload.ts").replace(/\\/g, "/");
    let startup: Set<string> | undefined;
    let home: Set<string> | undefined;
    let pricing: Set<string> | undefined;
    let pricingShared: Set<string> | undefined;
    let session: Set<string> | undefined;
    let creation: Set<string> | undefined;
    let bootstrap: Set<string> | undefined;
    let agent: Set<string> | undefined;
    let services: Set<string> | undefined;
    return {
        name(id: string, context: ChunkingContext) {
            // React Router also uses Vite's dynamic-import helper. Keep it and
            // resilientPreload's shared state independent of the hashed route map.
            if (id === "\0vite/preload-helper.js" || id === preloadModule) return "preload-runtime";
            bootstrap ??= staticModules(webDir, ["src/main.tsx"], context);
            startup ??= staticModules(webDir, [
                "src/application.tsx", "src/layouts/user-layout.tsx",
            ], context);
            home ??= staticModules(webDir, ["src/pages/home/index.tsx"], context);
            pricing ??= staticModules(webDir, ["src/pages/membership/index.tsx"], context);
            pricingShared ??= sharedStaticModules(pricing, resolve(webDir, "src/pages/membership/index.tsx").replace(/\\/g, "/"), context);
            session ??= staticModules(webDir, ["src/lib/user-session.ts"], context);
            creation ??= staticModules(webDir, ["src/pages/create/index.tsx"], context);
            agent ??= staticModules(webDir, ["src/components/canvas/canvas-cloud-agent-panel.tsx"], context);
            services ??= staticModules(webDir, signedInServices, context);
            // Keep the tiny entry independent of the workspace (including /welcome).
            if (bootstrap.has(id)) return id.includes("/node_modules/") ? null : "entry-bootstrap";
            if (startup.has(id)) return id.includes("/node_modules/") ? "workspace-controls" : "workspace-startup";
            // Session recovery is needed on every private route, including admin.
            // Shared stores must not make it import the lobby or creation page.
            // The embedded composer reads shared stores, but it never needs
            // the rest of session recovery or the rich-text editor on first paint.
            if (session.has(id) && creation.has(id)) return "creation-session-shared";
            if (session.has(id)) return id.includes("/node_modules/") ? "session-controls" : "workspace-session";
            if (pricingShared.has(id) && creation.has(id)) return "creation-pricing-shared";
            if (pricingShared.has(id)) return id.includes("/node_modules/") ? "pricing-shared-controls" : "pricing-shared";
            if (pricing.has(id)) return id.includes("/node_modules/") ? "pricing-controls" : "pricing-screen";
            // A background consumer must not import a page just to read its shared data.
            // Keep the public lobby independent of the signed-in agent's controls.
            if (services.has(id) && (home.has(id) || creation.has(id) || agent.has(id))) return "workspace-service-shared";
            if (home.has(id) && agent.has(id)) return "lobby-agent-shared";
            if (home.has(id)) return id.includes("/node_modules/") ? "home-controls" : "home-content";
            if (creation.has(id) && agent.has(id)) return id.includes("/node_modules/") ? "creation-agent-controls" : "creation-agent-shared";
            if (creation.has(id)) return id.includes("/node_modules/") ? "creation-controls" : "workspace-creation";
            if (agent.has(id)) return id.includes("/node_modules/") ? "agent-controls" : "workspace-agent";
            return null;
        },
        minSize: 0,
        priority: 25,
        includeDependenciesRecursively: false,
    };
}

/** Coalesce small canvas dependencies while preserving every lazy entry boundary. */
export function canvasRouteChunks(webDir: string) {
    let library: Set<string> | undefined;
    let editor: Set<string> | undefined;
    let libraryShared: Set<string> | undefined;
    let editorShared: Set<string> | undefined;
    let services: Set<string> | undefined;
    return {
        name(id: string, context: ChunkingContext) {
            library ??= staticModules(webDir, ["src/pages/canvas/index.tsx"], context);
            editor ??= staticModules(webDir, ["src/pages/canvas/project.tsx"], context);
            libraryShared ??= sharedStaticModules(library, resolve(webDir, "src/pages/canvas/index.tsx").replace(/\\/g, "/"), context);
            editorShared ??= sharedStaticModules(editor, resolve(webDir, "src/pages/canvas/project.tsx").replace(/\\/g, "/"), context);
            services ??= staticModules(webDir, signedInServices, context);
            // Other routes share these helpers, but must never import a canvas entry
            // just to use them. List callers also must not fetch editor-only helpers.
            if (services.has(id) && (libraryShared.has(id) || editorShared.has(id))) return "canvas-service-shared";
            if (libraryShared.has(id)) return "canvas-library-common";
            if (editorShared.has(id)) return "canvas-editor-common";
            if (library.has(id)) return "canvas-library";
            if (editor.has(id)) return "canvas-editor";
            return null;
        },
        minSize: 0,
        priority: 24,
        includeDependenciesRecursively: false,
        entriesAware: false,
    };
}
