import type { LogicalModelQuote } from "./api/logical-models";
import { quoteDirectorModel, type DirectorTextModel } from "./director-models";
import { createGenerationTask, waitForGenerationTask, type CreateTaskInput } from "./api/task-center";
import type { DirectorScene } from "@/types/director";
import { currentLocaleText as t } from "@/lib/canvas/director/director-locale";
import { compilePlanDtoToPrevis } from "@/lib/canvas/director/director-plan-compiler";
import { PREVIS_TEMPLATES } from "@/lib/canvas/director/director-asset-registry";
import { applyPrevisEditIntents } from "@/lib/canvas/director/director-plan-edit";

type PlanInput = { canvasId: string; nodeId?: string; scene: DirectorScene; model: DirectorTextModel; prompt: string; sourceNodeId: string; sourceRowId: string; protocol: "previs-v2" | "previs-v2-edit" };
type PlanOptions = { signal: AbortSignal; assertCurrent: () => void; confirm: (quote: LogicalModelQuote) => Promise<boolean> };
type PlanApi = { quote: typeof quoteDirectorModel; create: typeof createGenerationTask; wait: typeof waitForGenerationTask };
type EditResult = { scene: DirectorScene; warnings: string[] };
export function generateDirectorPlan(input: PlanInput & { protocol: "previs-v2-edit" }, options: PlanOptions, api?: PlanApi): Promise<EditResult | null>;
export function generateDirectorPlan(input: PlanInput & { protocol?: "previs-v2" }, options: PlanOptions, api?: PlanApi): Promise<DirectorScene | null>;
export function generateDirectorPlan(input: PlanInput, options: PlanOptions, api?: PlanApi): Promise<DirectorScene | EditResult | null>;
export async function generateDirectorPlan(input: PlanInput, options: PlanOptions, api: PlanApi = { quote: quoteDirectorModel, create: createGenerationTask, wait: waitForGenerationTask }) {
    const request: CreateTaskInput = {
        projectId: input.canvasId,
        type: "canvas_text",
        operation: "director_plan",
        model: input.model.modelKey,
        prompt: input.prompt,
        input: {
            mode: "text",
            config: { channelId: input.model.channelId, model: input.model.modelKey },
            directorSceneId: input.scene.id,
            directorNodeId: input.nodeId,
            directorSnapshot: input.scene,
            sourceNodeId: input.sourceNodeId,
            sourceRowId: input.sourceRowId,
            protocol: input.protocol,
        },
    };
    const { quote } = await api.quote(request, options.signal);
    options.assertCurrent();
    if (!(await options.confirm(quote))) return null;
    options.assertCurrent();
    const task = await api.create({ ...request, maxChargeMicrocredits: quote.amountMicrocredits });
    let latest = task;
    const result = await api
        .wait(task.id, {
            initialTask: task,
            signal: options.signal,
            onTaskUpdate: (value) => {
                latest = value;
            },
        })
        .catch((error) => {
            if (latest.status === "failed" || latest.status === "cancelled") throw new Error(t(latest.billing?.status === "refunded" ? "previs.ai.refunded" : "previs.ai.failed"));
            throw error;
        });
    options.assertCurrent();
    if (result.status !== "succeeded") throw new Error(t(result.billing?.status === "refunded" ? "previs.ai.refunded" : "previs.ai.failed"));
    const output = JSON.parse(result.resultJson || "{}");
    if (input.protocol === "previs-v2-edit") {
        if (output.sceneId !== input.scene.id || output.edit?.baseRevision !== input.scene.previs?.revision) throw new Error(t("previs.ai.changed"));
        return applyPrevisEditIntents(input.scene, output.edit);
    }
    if (output.sceneId !== input.scene.id) throw new Error(t("previs.ai.changed"));
    return compilePlanDtoToPrevis(output.plan, PREVIS_TEMPLATES, { scene: input.scene }).scene;
}
