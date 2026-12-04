import { describe, expect, test } from "bun:test";
import { zhCN as accountZh } from "../src/i18n/messages/areas/account/zh-CN";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { sidebarCheckinTitle, shouldShowSidebarCheckin } from "../src/lib/sidebar-checkin";

describe("sidebar checkin offer", () => {
    test("shows only when credits and a checkin bonus are enabled and today is unclaimed", () => {
        expect(shouldShowSidebarCheckin({ creditsEnabled: true, checkinBonusMicrocredits: 100_000_000, checkedInToday: false })).toBe(true);
        expect(shouldShowSidebarCheckin({ creditsEnabled: false, checkinBonusMicrocredits: 100_000_000, checkedInToday: false })).toBe(false);
        expect(shouldShowSidebarCheckin({ creditsEnabled: true, checkinBonusMicrocredits: 0, checkedInToday: false })).toBe(false);
        expect(shouldShowSidebarCheckin({ creditsEnabled: true, checkinBonusMicrocredits: 100_000_000, checkedInToday: true })).toBe(false);
    });

    test("uses the configured brand name instead of Buddy", () => {
        expect(sidebarCheckinTitle("影策")).toBe("影策加油站");
        expect(sidebarCheckinTitle(" 本地工作室 ")).toBe("本地工作室加油站");
        expect(sidebarCheckinTitle("")).toBe("影策加油站");
    });
});

describe("workspace account checkin card", () => {
    test("keeps the real claim action above storage in the account menu", () => {
        const account = readFileSync(resolve(import.meta.dir, "../src/components/layout/workspace-account-menu.tsx"), "utf8");
        const card = readFileSync(resolve(import.meta.dir, "../src/components/layout/workspace-sidebar-checkin.tsx"), "utf8");
        const checkinIndex = account.indexOf("<WorkspaceSidebarCheckin collapsed={false} />");
        const storageIndex = account.indexOf("<WorkspaceSidebarStorageMeter collapsed={false}");

        expect(checkinIndex).toBeGreaterThan(-1);
        expect(storageIndex).toBeGreaterThan(checkinIndex);
        expect(card).toContain('t("account.layout.checkin.claim")');
        expect(accountZh.layout.checkin.claim).toBe("立即领取");
        expect(card).toMatch(/offerBefore"\)\}\s+<em>\{amount\}<\/em>\s+\{t\("account\.layout\.checkin\.offerAfter"\)\}/);
        expect(accountZh.layout.checkin).toMatchObject({ offerBefore: "今日", offerAfter: "积分" });
        expect(card).toContain("checkinCredits()");
    });
});
