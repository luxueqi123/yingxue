import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("team quarterly pricing and recoverable purchase prerequisites", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/team-pricing.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(Number(output.match(/^\s*(\d+) pass\s*$/m)?.[1])).toBeGreaterThanOrEqual(20);
}, 65_000);
