import { http } from "./request";
import type { CreatorClipLibrary, CreatorTool, VideoTemplateRankings } from "./workbench";

export const getCreatorTools = (signal: AbortSignal, videoOnly: boolean) =>
    http.get<{ tools: CreatorTool[] }>("/public/creator-tools", { params: videoOnly ? { surface: "video-templates" } : undefined, signal, session: "shared" });

export const getCreatorClips = (toolId: string, signal: AbortSignal) =>
    http.get<CreatorClipLibrary>(`/public/video-templates/${encodeURIComponent(toolId)}/clips`, { signal, session: "shared" });

export const getVideoTemplateRankings = (signal: AbortSignal) =>
    http.get<VideoTemplateRankings>("/public/video-template-rankings", { signal, session: "shared" });
