import { expect, test } from "bun:test";
import { discountPercent, displayPrice, exampleCost, offer, periods } from "../src/pages/membership/pricing-offers";
import type { MembershipPlan } from "../src/services/api/membership";

const plan: MembershipPlan = {
    id: "creator",
    name: "Standard",
    description: "",
    enabled: true,
    version: 1,
    sortOrder: 1,
    currency: "CNY",
    monthlyAmountFen: 2000,
    quarterlyAmountFen: 5400,
    annualAmountFen: 18000,
    monthlyProductId: "monthly",
    quarterlyProductId: "quarterly",
    annualProductId: "annual",
    monthlyCreditsMicrocredits: 1000_000_000,
    creditsAtPurchase: false,
    concurrentTasks: 1,
    storageBytes: 0,
    creditGraceDays: 0,
};

test("billing periods use the configured product and full-term price", () => {
    expect(periods.map((p) => offer(plan, p.months))).toEqual([
        { id: "annual", price: 18000 },
        { id: "quarterly", price: 5400 },
        { id: "monthly", price: 2000 },
    ]);
});
test("lower credits delivered at purchase do not imply a discount on the same benefits", () => {
    expect(discountPercent(plan, 12)).toBe(25);
    expect(discountPercent(plan, 3)).toBe(10);
    expect(discountPercent({ ...plan, creditsAtPurchase: true }, 12)).toBe(0);
    expect(discountPercent({ ...plan, monthlyAmountFen: 0 }, 3)).toBe(0);
});
test("display conversions use the configured settlement rate and keep native pricing without a rate", () => {
    expect(displayPrice(7000, "CNY", "USD", "7")).toBe("$10.00");
    expect(displayPrice(2550, "USD", "CNY", "7")).toBe("¥178.50");
    expect(displayPrice(2550, "USD", "CNY")).toBe("$25.50");
});

test("catalog estimates apply real fixed or duration tiers and leave usage metering unquantified", () => {
    expect(exampleCost({ billingMode: "per_second", unitPriceMicrocredits: 6_000_000 }, 5)).toBe(30_000_000);
    expect(exampleCost({ billingMode: "fixed_request", unitPriceMicrocredits: 20_000_000 }, 5)).toBe(20_000_000);
    expect(exampleCost({ billingMode: "token", unitPriceMicrocredits: 15 })).toBeUndefined();
    expect(exampleCost({ billingMode: "per_second", unitPriceMicrocredits: 5 })).toBeUndefined();
    expect(exampleCost({ billingMode: "fixed_request", unitPriceMicrocredits: 0 })).toBeUndefined();
});
