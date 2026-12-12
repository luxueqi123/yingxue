import { expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import * as routes from "../src/lib/workspace-route-modules";

const pendingCreation = spyOn(routes, "loadCreatePage").mockImplementation(() => new Promise<never>(() => {}));
const { default: IndexPage } = await import("../src/pages/home");
pendingCreation.mockRestore();

test("the gallery anchor and creation section are present while the creation chunk is pending", () => {
    const html = renderToStaticMarkup(
        <MemoryRouter>
            <QueryClientProvider client={new QueryClient()}>
                <IndexPage />
            </QueryClientProvider>
        </MemoryRouter>,
    );
    expect(html).toContain('href="#ltv-show-title"');
    expect(html).toMatch(/<section class="ltv-creation-workspace"[^>]*><div class="home-creation-placeholder"/);
    expect(html).toContain('id="ltv-show-title"');
    expect(html).not.toContain('class="inspiration-gallery');
});
