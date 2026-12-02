import { env, InferenceSession, Tensor } from "onnxruntime-web/webgpu";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { depthModelAsset } from "@/lib/canvas/browser-depth-model";

// Single-threaded WASM also works on non-cross-origin-isolated pages.
env.wasm.numThreads = 1;
const moduleURL = new URL(runtime, self.location.origin);
// The original immutable URL was served as octet-stream before the module MIME fix.
moduleURL.searchParams.set("format", "esm");
env.wasm.wasmPaths = { mjs: moduleURL.href, wasm: new URL(wasm, self.location.origin).href };
let session: InferenceSession;
let range: { low: number; high: number } | undefined;
const mean = [0.485, 0.456, 0.406];
const std = [0.229, 0.224, 0.225];

async function start() {
    const url = new URL(import.meta.env.BASE_URL + depthModelAsset, self.location.origin).href;
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (gpu && (await gpu.requestAdapter().catch(() => null))) {
        try {
            session = await InferenceSession.create(url, { executionProviders: ["webgpu", "wasm"] });
            return;
        } catch {
            // Adapter availability alone does not guarantee support for this quantized graph.
        }
    }
    session = await InferenceSession.create(url, { executionProviders: ["wasm"] });
}

async function estimate(frame: Blob) {
    const bitmap = await createImageBitmap(frame);
    const { width, height } = bitmap;
    const scale = 518 / Math.max(width, height);
    const w = Math.max(14, Math.round((width * scale) / 14) * 14);
    const h = Math.max(14, Math.round((height * scale) / 14) * 14);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, w, h);
    const plane = w * h;
    const floats = new Float32Array(plane * 3);
    for (let c = 0; c < 3; c++) {
        for (let i = 0; i < plane; i++) floats[c * plane + i] = (pixels.data[i * 4 + c] / 255 - mean[c]) / std[c];
    }
    const tensor = new Tensor("float32", floats, [1, 3, h, w]);
    const { predicted_depth: prediction } = await session.run({ pixel_values: tensor });
    try {
        const values = prediction.data as Float32Array;
        let low = Infinity;
        let high = -Infinity;
        for (const v of values) {
            if (v < low) low = v;
            if (v > high) high = v;
        }
        if (!Number.isFinite(low) || !Number.isFinite(high) || values.length !== plane) throw new Error("Invalid depth model output");
        range = range ? { low: range.low * 0.75 + low * 0.25, high: range.high * 0.75 + high * 0.25 } : { low, high };
        const gain = 255 / Math.max(0.00001, range.high - range.low);
        for (let i = 0; i < plane; i++) {
            const gray = (values[i] - range.low) * gain;
            pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = gray;
        }
    } finally {
        prediction.dispose();
        tensor.dispose();
    }
    ctx.putImageData(pixels, 0, 0);
    const output = new OffscreenCanvas(width, height);
    output.getContext("2d")!.drawImage(canvas, 0, 0, width, height);
    return output.convertToBlob({ type: "image/png" });
}

self.onmessage = async ({ data }: MessageEvent<Blob | "start">) => {
    try {
        if (data === "start") {
            await start();
            self.postMessage({ ready: true });
        } else {
            self.postMessage({ frame: await estimate(data) });
        }
    } catch (err) {
        self.postMessage({ error: err instanceof Error ? err.message : String(err) });
    }
};
