import { readFileSync } from "node:fs";
import { compilePlanDtoToPrevis } from "../src/lib/canvas/director/director-plan-compiler";
import { applyPrevisEditIntents, type PrevisEditDto } from "../src/lib/canvas/director/director-plan-edit";
import { PREVIS_TEMPLATES } from "../src/lib/canvas/director/director-asset-registry";
import type { PrevisPlanCompileContext } from "../src/lib/canvas/director/director-plan-dto";

export function compileDirectorOutput({ protocol, actors, scene, sceneId, value }: PrevisPlanCompileContext & { protocol: string; value: unknown }) {
    if (protocol === "previs-v2") return compilePlanDtoToPrevis(value, PREVIS_TEMPLATES, { actors, scene, sceneId }).scene;
    if (protocol === "previs-v2-edit" && scene) return applyPrevisEditIntents(scene, value as PrevisEditDto).scene;
    throw new Error("unsupported_protocol");
}

if (require.main === module) {
    try {
        compileDirectorOutput(JSON.parse(readFileSync(0, "utf8")));
        process.stdout.write("ok");
    } catch (error) {
        // Keep model and project content out of worker logs.
        const message = error instanceof Error ? error.message : "";
        process.stdout.write(/(?:校验失败|修改校验失败)：([a-z_]+)/.exec(message)?.[1] || "invalid_plan");
        process.exitCode = 1;
    }
}
