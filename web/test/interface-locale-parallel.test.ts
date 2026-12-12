import { expect, test } from "bun:test";

const entry = new URL("../src/lib/interface-locale.ts", import.meta.url).href;
const catalogs = new URL("../src/i18n/locale-catalogs.ts", import.meta.url).href;

function checkLoad(locale: string, assertions: string) {
    const legacyEntry = new URL(`../src/lib/locales/${locale}.ts`, import.meta.url).href;
    // Isolate mocks from the locale preload and the other language/store tests.
    const result = Bun.spawnSync([process.execPath, "--eval", `
        import { mock } from "bun:test";
        import assert from "node:assert/strict";
        const legacy = Promise.withResolvers();
        const native = Promise.withResolvers();
        const calls = [];
        const bundle = { home: "Localized home" };
        mock.module(${JSON.stringify(catalogs)}, () => ({
            legacyMessagesFromNative: () => ({}),
            nativeLocaleMessage: () => undefined,
            loadNativeLocale: (...args) => { calls.push(args); return native.promise; },
        }));
        mock.module(${JSON.stringify(legacyEntry)}, async () => ({ default: await legacy.promise }));
        const { loadInterfaceLocale, getLoadedInterfaceLocale } = await import(${JSON.stringify(entry)});
        const first = loadInterfaceLocale(${JSON.stringify(locale)});
        assert.equal(loadInterfaceLocale(${JSON.stringify(locale)}), first);
        ${assertions}
    `], { stdout: "pipe", stderr: "pipe" });
    expect(new TextDecoder().decode(result.stderr)).toBe("");
    expect(result.exitCode).toBe(0);
}

for (const locale of ["en-US", "ja-JP", "ko-KR"]) {
    test(`${locale} starts its independent native load before the legacy import completes`, () => {
        checkLoad(locale, `
            assert.deepEqual(calls, [[${JSON.stringify(locale)}]]);
            assert.equal(getLoadedInterfaceLocale(${JSON.stringify(locale)}), undefined);
            let complete = false;
            first.then(() => { complete = true; });
            legacy.resolve(bundle);
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.equal(complete, false);
            native.resolve({ native: "Native message" });
            assert.equal(await first, bundle);
            assert.equal(loadInterfaceLocale(${JSON.stringify(locale)}), first);
            assert.equal(calls.length, 1);
        `);
    });
}

test("mapped languages wait for and receive their legacy bundle", () => {
    checkLoad("es-ES", `
        assert.deepEqual(calls, []);
        legacy.resolve(bundle);
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.deepEqual(calls, [["es-ES", bundle]]);
        native.resolve({ native: "Mapped message" });
        assert.equal(await first, bundle);
    `);
});

test("failed parallel native loads still reject and allow another complete load", () => {
    checkLoad("en-US", `
        legacy.resolve(bundle);
        await new Promise(resolve => setTimeout(resolve, 0));
        const failure = new Error("native chunk unavailable");
        const rejected = assert.rejects(first, error => error === failure);
        native.reject(failure);
        await rejected;
        const retryNative = Promise.withResolvers();
        native.promise = retryNative.promise;
        const retry = loadInterfaceLocale("en-US");
        assert.notEqual(retry, first);
        assert.equal(loadInterfaceLocale("en-US"), retry);
        assert.equal(calls.length, 2);
        retryNative.resolve({ native: "Recovered message" });
        assert.equal(await retry, bundle);
    `);
});
