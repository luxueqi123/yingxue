import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Plugin } from "vite";
import { depthModelAsset, depthModelSha256 } from "../src/lib/canvas/browser-depth-model";

const modelUrl = "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx";

export function browserDepthModel(webDir: string): Plugin {
    const cache = resolve(webDir, "node_modules/.cache/browser-depth", depthModelSha256 + ".onnx");
    const verify = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex") === depthModelSha256;
    async function readModel() {
        try {
            const bytes = await readFile(cache);
            if (verify(bytes)) return bytes;
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        }
        const response = await fetch(modelUrl);
        if (!response.ok) throw new Error(`Depth Anything V2 Small download failed (HTTP ${response.status})`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!verify(bytes)) throw new Error("Depth Anything V2 Small checksum mismatch");
        await mkdir(dirname(cache), { recursive: true });
        const partial = cache + "." + randomUUID();
        try {
            await writeFile(partial, bytes);
            await rename(partial, cache);
        } finally {
            await rm(partial, { force: true });
        }
        return bytes;
    }
    return {
        name: "browser-depth-model",
        async generateBundle() {
            this.emitFile({ type: "asset", fileName: depthModelAsset, source: await readModel() });
        },
        configureServer(server) {
            server.middlewares.use("/" + depthModelAsset, (_req, res, next) => {
                void readModel()
                    .then((bytes) => {
                        res.setHeader("Content-Type", "application/octet-stream");
                        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
                        res.end(bytes);
                    })
                    .catch(next);
            });
        },
    };
}
