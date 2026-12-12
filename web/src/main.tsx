import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import { handleEntryLoadError, installChunkRecovery } from "@/lib/chunk-recovery";
import "./styles/bootstrap-error.css";
import { runLocalRuntimeBootstrap } from "@/services/local-runtime-bootstrap";
import { isIsolatedDevRepro } from "@/lib/dev-repro";

installChunkRecovery();

runLocalRuntimeBootstrap(
    {
        get href() {
            return window.location.href;
        },
        replaceUrl(url) {
            window.history.replaceState(window.history.state, "", url);
        },
        removeStorageItem(key) {
            window.localStorage.removeItem(key);
        },
    },
    () => {
        // Appearance updates the shared store independently; a slow backend must not block either entry.
        if (!isIsolatedDevRepro(import.meta.env.DEV, window.location.pathname)) {
            void import("@/services/appearance-bootstrap").then(module => module.bootstrapAppearance()).catch(console.warn);
        }
        if (/^\/welcome\/?$/.test(window.location.pathname)) window.history.replaceState(window.history.state, "", "/home");
        {
            // Start the lobby and its shell alongside the application, avoiding nested import waterfalls.
            if (/^\/(?:home\/?)?$/.test(window.location.pathname)) {
                void import("@/layouts/user-layout").catch(console.warn);
                void import("@/pages/home").catch(console.warn);
                void import("@/pages/create").catch(console.warn);
            }
            if (/^\/(?:pricing|membership)\/?$/.test(window.location.pathname)) {
                void import("@/layouts/user-layout").catch(console.warn);
                void import("@/pages/membership").catch(console.warn);
                void import("@/pages/membership/catalog").then(({ prefetchPublicPlans }) => prefetchPublicPlans()).catch(console.warn);
            }
            const path = window.location.pathname;
            if (/^\/(?:video-templates|ai-video-templates)(?:\/|$)/.test(path)) {
                void import("@/pages/workbench/creator-catalog-query").then(module => module.startVideoTemplateCatalog()).catch(console.warn);
                if (path.split("/")[2]) void import("@/pages/workbench/creator-template-detail").catch(console.warn);
                else void import("@/pages/workbench/creator-video-templates").catch(console.warn);
            } else if (/^\/(?:blog(?:\/[^/]+)?|about|help)\/?$/.test(path)) {
                void import("@/pages/guide").catch(console.warn);
            } else if (/^\/(?:toolbox|workbench)\/?$/.test(path)) {
                void import("@/pages/workbench/creator-catalog-query").then(module => module.startContentToolboxCatalog()).catch(console.warn);
                void import("@/pages/workbench/creator-catalog").catch(console.warn);
            } else if (/^\/referral\/?$/.test(path)) {
                void import("@/pages/referral").catch(console.warn);
            }
            const applicationReady = import("./application");
            void applicationReady.then(module => module?.mountApplication()).catch(handleEntryLoadError);
        }
    },
);
