import { expect, test } from "bun:test";
import { bannerDestinationEnabled, commerceBannerFeed, commerceBannerRoute, slideKey } from "../src/lib/announcements/commerce-banner-feed";
import type { MembershipPlan } from "../src/services/api/membership";

const priced = {
    id: "creator",
    name: "Standard",
    family: "creator",
    enabled: true,
    version: 2,
    currency: "CNY",
    annualProductId: "year",
    annualAmountFen: 202208,
    monthlyAmountFen: 20221,
    creditsAtPurchase: true,
} as MembershipPlan;
const translate = (key: string, args?: Record<string, string | number>) => [key, ...Object.values(args ?? {})].join(" ");

test("local feature switches apply to relative and same-site banner links only", () => {
    const origin = "https://canvas.example";
    const features = { creatorMcpEnabled: false, customChannelsEnabled: false };
    for (const link of ["/mcp", "/api-keys/", origin + "/MCP/?client=app", origin + "/api-keys#models"]) {
        expect(bannerDestinationEnabled(link, origin, features)).toBe(false);
        expect(bannerDestinationEnabled(link, origin, { creatorMcpEnabled: true, customChannelsEnabled: true })).toBe(true);
    }
    for (const link of ["/pricing", "", "https://docs.example/mcp"]) expect(bannerDestinationEnabled(link, origin, features)).toBe(true);
});

test("commerce slides run across public creator pages and stay off canvas/admin routes", () => {
    expect(["/", "/pricing", "/video-templates/", "/membership", "/mcp", "/blog/build-log-01"].map(commerceBannerRoute)).toEqual([true, true, true, true, true, true]);
    expect(["/gallery", "/canvas", "/admin/settings"].some(commerceBannerRoute)).toBe(false);
});
test("published annual prices, holiday countdowns, and world-engine launch path are used", () => {
    const feed = commerceBannerFeed([priced], translate, Date.UTC(2026, 11, 13, 0, 0, 0));
    expect(feed.map((item) => item.id)).toEqual(["annual-membership", "holiday-christmas-promo", "holiday-newyear-promo", "mcp-agent-connect", "world-engine"]);
    const [annual, christmas, newYear, mcp, world] = feed;
    expect(annual.title).toContain("Standard");
    expect(annual.title).toContain("¥2,022.08");
    expect(annual.link).toBe("/pricing?audience=personal&months=12");
    expect(christmas.countdownTargetMs).toBeGreaterThan(Date.UTC(2026, 11, 13, 0, 0, 0));
    expect(newYear.countdownTargetMs).toBeGreaterThan(christmas.countdownTargetMs ?? 0);
    expect(mcp.link).toBe("/mcp");
    expect(world.link).toBe("/canvas?tool=world");
    expect(slideKey(annual)).not.toBe(slideKey(commerceBannerFeed([{ ...priced, version: 3, annualAmountFen: 199900 }], translate)[0]));
});
test("a plan without an enabled annual product falls back without leaking disabled plan pricing", () => {
    const feed = commerceBannerFeed(
        [
            { ...priced, enabled: false },
            { ...priced, family: "home" },
            { ...priced, annualProductId: "" },
        ],
        translate,
    );
    expect(feed.map((item) => item.id)).toEqual(["annual-membership-fallback", "holiday-christmas-promo", "holiday-newyear-promo", "mcp-agent-connect", "world-engine"]);
    expect(feed[0].title).not.toContain("Standard");
});
