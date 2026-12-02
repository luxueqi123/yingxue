import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { resetFFmpeg, runFFmpegTask } from "@/lib/canvas/canvas-video-merge";
import { probeVideo } from "@/lib/canvas/canvas-video-concat";
import { getMediaBlob, resolveMediaUrl } from "./file-storage";
import type { CanvasNodeData } from "@/types/canvas";

export type DepthProgress = { phase: "loading" | "decoding" | "frames" | "encoding"; done: number; total: number };
const fps = 12;

async function processVideo(ffmpeg: FFmpeg, source: Blob, progress: (step: DepthProgress) => void, signal: AbortSignal) {
    const worker = new Worker(new URL("./browser-video-depth.worker.ts", import.meta.url), { type: "module" });
    const cancel = () => {
        worker.terminate();
        resetFFmpeg(ffmpeg);
    };
    signal.addEventListener("abort", cancel, { once: true });
    const infer = (input: Blob | "start") =>
        new Promise<{ frame: Blob }>((resolve, reject) => {
            signal.throwIfAborted();
            const abort = () => reject(signal.reason);
            signal.addEventListener("abort", abort, { once: true });
            worker.onmessage = ({ data }) => {
                signal.removeEventListener("abort", abort);
                if (data.error) reject(new Error(data.error));
                else resolve(data);
            };
            worker.onerror = (event) => {
                signal.removeEventListener("abort", abort);
                reject(new Error(event.message || "Depth worker failed"));
            };
            worker.postMessage(input);
        });
    const exec = async (args: string[]) => {
        signal.throwIfAborted();
        if ((await ffmpeg.exec(["-y", "-v", "error", ...args])) !== 0) throw new Error("FFmpeg: " + args.at(-1));
    };
    const fileBytes = async (name: string) => (await ffmpeg.readFile(name)) as Uint8Array<ArrayBuffer>;
    try {
        await ffmpeg.createDir("/depth");
        await ffmpeg.writeFile("/depth/source", new Uint8Array(await source.arrayBuffer()));
        const probe = await probeVideo(ffmpeg, "/depth/source");
        const stream = probe.streams?.find((item) => item.codec_type === "video");
        const duration = Number(stream?.duration) || Number(probe.format?.duration);
        if (!stream?.width || !stream.height || !Number.isFinite(duration) || duration <= 0) throw new Error("Invalid source video duration or dimensions");
        await infer("start");
        const total = Math.max(1, Math.ceil(duration * fps - 0.001));
        const segments: string[] = [];
        let done = 0;
        // Limit decoded frames in FFmpeg's in-memory filesystem to a four-second window.
        for (let start = 0; start < total; start += 4 * fps) {
            const count = Math.min(4 * fps, total - start);
            progress({ phase: "decoding", done, total });
            await exec([
                "-ss",
                String(start / fps),
                "-i",
                "/depth/source",
                "-map",
                "0:v:0",
                "-vf",
                `fps=${fps}:round=up,scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2`,
                "-frames:v",
                String(count),
                "-threads",
                "1",
                "-q:v",
                "3",
                "/depth/in-%04d.jpg",
            ]);
            const frames = (await ffmpeg.listDir("/depth"))
                .map((entry) => entry.name)
                .filter((name) => /^in-\d+\.jpg$/.test(name))
                .sort();
            if (!frames.length) throw new Error("FFmpeg: no decoded frames");
            for (const name of frames) {
                const result = await infer(new Blob([await fileBytes("/depth/" + name)], { type: "image/jpeg" }));
                await ffmpeg.deleteFile("/depth/" + name);
                const outputName = "/depth/map-" + name.slice(3, -4) + ".png";
                await ffmpeg.writeFile(outputName, new Uint8Array(await result.frame.arrayBuffer()));
                progress({ phase: "frames", done: ++done, total });
            }
            const segment = "segment-" + segments.length + ".mp4";
            progress({ phase: "encoding", done, total });
            await exec(["-framerate", String(fps), "-i", "/depth/map-%04d.png", "-c:v", "libx264", "-preset", "veryfast", "-threads", "1", "-pix_fmt", "yuv420p", "/depth/" + segment]);
            for (const name of frames) await ffmpeg.deleteFile("/depth/map-" + name.slice(3, -4) + ".png");
            segments.push(segment);
        }
        await ffmpeg.writeFile("/depth/segments.txt", segments.map((name) => "file '" + name + "'").join("\n"));
        await exec(["-f", "concat", "-safe", "1", "-i", "/depth/segments.txt", "-c", "copy", "-movflags", "+faststart", "/depth/result.mp4"]);
        return new Blob([await fileBytes("/depth/result.mp4")], { type: "video/mp4" });
    } finally {
        signal.removeEventListener("abort", cancel);
        worker.terminate();
        if (!signal.aborted) resetFFmpeg(ffmpeg);
    }
}

export function captureBrowserVideoDepth(source: Blob, progress: (step: DepthProgress) => void, signal: AbortSignal) {
    progress({ phase: "loading", done: 0, total: 0 });
    return runFFmpegTask((ffmpeg) => processVideo(ffmpeg, source, progress, signal), undefined, signal);
}

export async function captureNodeDepth(node: CanvasNodeData, progress: (step: DepthProgress) => void, signal: AbortSignal) {
    const key = node.metadata?.storageKey;
    let source = key ? await getMediaBlob(key) : undefined;
    if (!source) {
        const url = await resolveMediaUrl(key, node.metadata?.content);
        if (!url) throw new Error("Source video unavailable");
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Source video: HTTP ${response.status}`);
        source = await response.blob();
    }
    return captureBrowserVideoDepth(source, progress, signal);
}
