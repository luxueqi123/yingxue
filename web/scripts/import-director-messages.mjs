// Run with Bun and a local checkout of echoD886/dramacanva at 32f9e9fb.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const source = resolve(process.argv[2], "src/i18n");
const target = fileURLToPath(new URL("../src/lib/canvas/director/messages/", import.meta.url));
const { loadMessages, translateMessage, MESSAGE_LOCALES } = await import(pathToFileURL(join(source, "messages.ts")).href);
const { default: base } = await import(pathToFileURL(join(source, "messages/zh-CN.ts")).href);
const keys = new Set(Object.keys(base).filter((k) => /^(?:previs\.|director|canvasExtra\.director)/.test(k)));
for (const dir of ["components/canvas/director", "lib/canvas/director", "services"]) {
    const root = fileURLToPath(new URL(`../src/${dir}/`, import.meta.url));
    for (const file of await readdir(root)) {
        if (!/director.*\.tsx?$/.test(file)) continue;
        const code = await readFile(join(root, file), "utf8");
        for (const [, key] of code.matchAll(/["`']([\w-]+(?:\.[\w-]+)+)["`']/g)) if (Object.hasOwn(base, key)) keys.add(key);
    }
}
await mkdir(target, { recursive: true });
for (const locale of MESSAGE_LOCALES) {
    await loadMessages(locale);
    const catalog = Object.fromEntries([...keys].sort().map((key) => [key, translateMessage(locale, key)]));
    await writeFile(join(target, locale + ".json"), JSON.stringify(catalog, null, 4) + "\n");
}
console.log(`Director locale keys: ${keys.size}, locales: ${MESSAGE_LOCALES.length}`);
