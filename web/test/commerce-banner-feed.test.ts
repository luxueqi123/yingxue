import { expect, test } from "bun:test";
import { commerceBannerFeed, commerceBannerRoute, slideKey } from "../src/lib/announcements/commerce-banner-feed";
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

test("commerce slides run on the public template and pricing paths only", () => {
    expect(["/pricing", "/video-templates/", "/membership"].map(commerceBannerRoute)).toEqual([true, true, true]);
    expect(["/", "/gallery", "/canvas", "/admin/settings"].some(commerceBannerRoute)).toBe(false);
});
test("published annual prices and actual world-engine launch path are used", () => {
    const [annual, world] = commerceBannerFeed([priced], translate);
    expect(annual.title).toBe("creator.bannerAnnual Standard ¥2,022.08");
    expect(annual.link).toBe("/pricing?audience=personal&months=12");
    expect(world.link).toBe("/canvas?tool=world");
    expect(slideKey(annual)).not.toBe(slideKey(commerceBannerFeed([{ ...priced, version: 3, annualAmountFen: 199900 }], translate)[0]));
});
test("a plan without an enabled annual product does not become a promotion", () => {
    const feed = commerceBannerFeed(
        [
            { ...priced, enabled: false },
            { ...priced, family: "home" },
            { ...priced, annualProductId: "" },
        ],
        translate,
    );
    expect(feed.map((item) => item.id)).toEqual(["world-engine"]);
});
