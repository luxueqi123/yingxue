import { expect, test } from "bun:test";
import { i18n, translate } from "@/i18n";
import { useLocaleStore as store } from "@/stores/use-locale-store";

test("readiness reuses the initial Chinese bundle and language switches register each complete bundle once", async () => {
    const original = store.getState();
    store.setState({ locale: "zh-CN", ready: true });
    const hasEnglish = i18n.hasResourceBundle("en-US", "translation");
    const additions: string[] = [];
    const changes: string[] = [];
    const added = (locale: string) => {
        additions.push(locale);
    };
    const changed = (locale: string) => {
        changes.push(locale);
    };
    i18n.store.on("added", added);
    i18n.on("languageChanged", changed);
    try {
        store.setState({ ready: false });
        store.setState({ ready: true });
        expect(additions).toEqual([]);
        expect(changes).toEqual([]);
        for (const locale of ["en-US", "zh-CN", "en-US"] as const) {
            expect(await store.getState().setLocale(locale)).toBe(true);
            expect(translate("common.save")).toBe(locale === "en-US" ? "Save" : "保存");
            expect(translate("profileGitHub.linked", { username: "Ada" })).toContain("Ada");
        }
        expect(additions).toEqual(hasEnglish ? [] : ["en-US"]);
        expect(changes).toEqual(["en-US", "zh-CN", "en-US"]);
    } finally {
        i18n.store.off("added", added);
        i18n.off("languageChanged", changed);
        store.setState(original);
    }
});
