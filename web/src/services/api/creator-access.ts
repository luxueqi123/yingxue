import { http } from "./request";

export type CreatorKeyPermissions = { name: string; editCanvas: boolean; generate: boolean; produce: boolean; limitMicrocredits: number | null };
export type CreatorKey = CreatorKeyPermissions & { id: string; createdAt: string; spentMicrocredits: number };
const keys = "/creator/access-keys";
export const listCreatorKeys = (signal?: AbortSignal) => http.get<{ items: CreatorKey[] }>(keys, { signal });
export const createCreatorKey = (input: CreatorKeyPermissions) => http.post<{ key: CreatorKey; token: string }>(keys, input);
export const updateCreatorKey = (id: string, input: CreatorKeyPermissions) => http.patch<{ saved: boolean }>(`${keys}/${encodeURIComponent(id)}`, input);
export const revokeCreatorKey = (id: string) => http.delete<{ revoked: boolean }>(`${keys}/${encodeURIComponent(id)}`);
