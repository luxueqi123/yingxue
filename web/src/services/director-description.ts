import { lightDescriptionStage } from "@/lib/canvas/director/director-description-staging";
import type { LogicalModelQuote } from "./api/logical-models";
import { quoteDirectorModel, type DirectorTextModel } from "./director-models";
import { createGenerationTask, waitForGenerationTask, type CreateTaskInput } from "./api/task-center";
import type { DirectorScene } from "@/types/director";
import { compilePlanDtoToPrevis } from "@/lib/canvas/director/director-plan-compiler";
import { PREVIS_TEMPLATES } from "@/lib/canvas/director/director-asset-registry";
import type { PrevisPlanActor } from "@/lib/canvas/director/director-plan-dto";

export async function generateDirectorDescription(
    input: { description: string; canvasId: string; model: DirectorTextModel; actors?: PrevisPlanActor[] },
    options: { signal: AbortSignal; assertCurrent: () => void; confirm: (quote: LogicalModelQuote) => Promise<boolean>; failed: (taskId: string, refunded: boolean) => void },
    api = { quote: quoteDirectorModel, create: createGenerationTask, wait: waitForGenerationTask },
) {
    if (!input.description.trim() || input.description.length > 2000 || !input.canvasId || !input.model.id) throw new Error("Invalid director description request");
    const request: CreateTaskInput = {
        projectId: input.canvasId,
        type: "canvas_text",
        operation: "director_scene",
        model: input.model.modelKey,
        prompt: input.description,
        input: { mode: "text", config: { channelId: input.model.channelId, model: input.model.modelKey }, protocol: "previs-v2", ...(input.actors?.length ? { actors: input.actors } : {}) },
    };
    const { quote } = await api.quote(request, options.signal);
    options.signal.throwIfAborted();
    options.assertCurrent();
    if (!(await options.confirm(quote))) return undefined;
    options.signal.throwIfAborted();
    options.assertCurrent();
    const task = await api.create({ ...request, maxChargeMicrocredits: quote.amountMicrocredits });
    let latest = task;
    let result;
    try {
        result = await api.wait(task.id, {
            initialTask: task,
            signal: options.signal,
            onTaskUpdate: (value) => {
                latest = value;
            },
        });
    } catch (error) {
        options.signal.throwIfAborted();
        options.assertCurrent();
        if (latest.status !== "failed" && latest.status !== "cancelled") throw error;
        options.failed(task.id, latest.billing?.status === "refunded");
        return null;
    }
    options.signal.throwIfAborted();
    options.assertCurrent();
    if (result.status !== "succeeded") {
        options.failed(task.id, result.billing?.status === "refunded");
        return null;
    }
    let scene: DirectorScene;
    try {
        const output = JSON.parse(result.resultJson || "{}");
        if (typeof output.sceneId !== "string" || !output.sceneId) throw new Error("缺少预演场景 ID");
        scene = compilePlanDtoToPrevis(output.plan, PREVIS_TEMPLATES, { actors: input.actors?.length ? input.actors : undefined, sceneId: output.sceneId }).scene;
    } catch {
        options.failed(task.id, result.billing?.status === "refunded");
        return null;
    }
    if (
        !scene ||
        scene.version !== 1 ||
        !Array.isArray(scene.objects) ||
        !Array.isArray(scene.shots) ||
        !Array.isArray(scene.lights) ||
        !Array.isArray(scene.cameras) ||
        !scene.shots.some((s) => s.id === scene.activeShotId) ||
        scene.shots.some((s) => !scene.cameras.some((c) => c.id === s.cameraId))
    ) {
        options.failed(task.id, result.billing?.status === "refunded");
        return null;
    }
    return lightDescriptionStage(scene, input.description, !scene.previs && scene.stageLook === "studio");
}
