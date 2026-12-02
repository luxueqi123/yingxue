import { getModelCatalog, type LogicalModelQuote } from "./api/logical-models";
import { http } from "./api/request";
import type { CreateTaskInput } from "./api/task-center";

export type DirectorTextModel = { id: string; name: string; channelId: string; modelKey: string };

export async function listDirectorTextModels(): Promise<DirectorTextModel[]> {
    const { channels } = await getModelCatalog();
    if (!channels) throw new Error("模型目录响应无效");
    return channels.flatMap((channel) => channel.models.filter((model) => model.capability === "text" && model.available).map((model) => ({ id: model.id, name: model.displayName || model.modelKey, channelId: channel.id, modelKey: model.modelKey })));
}

export function quoteDirectorModel(request: CreateTaskInput, signal: AbortSignal) {
    return http.post<{ quote: LogicalModelQuote }>("/tasks/director/quote", request, { signal });
}
