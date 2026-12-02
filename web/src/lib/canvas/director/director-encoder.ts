import { FFmpeg } from "@ffmpeg/ffmpeg";
import ffmpegCoreURL from "@ffmpeg/core?url";
import ffmpegWasmURL from "@ffmpeg/core/wasm?url";
import { buildPrevisEncodeArgs } from "./director-encode-args";
import type { PrevisSequenceEncoder } from "./director-previs-export";

export function createPrevisSequenceEncoder(format: { width: number; height: number; fps: number }): PrevisSequenceEncoder {
    let ffmpeg: FFmpeg | undefined;
    let loading: Promise<FFmpeg> | undefined;
    let disposed = false;
    let aborted = false;
    let pendingFrames = 0;
    let writtenFrames = 0;
    const segments: string[] = [];
    const frameName = (index: number) => `frame-${String(index).padStart(6, "0")}.png`;
    let detachAbort = () => {};
    const getEncoder = async (signal?: AbortSignal) => {
        signal?.throwIfAborted();
        // 精确导出独占 worker，取消时可终止编码，不影响合并或预览转码的共享实例。
        const instance = (ffmpeg ??= new FFmpeg());
        loading ??= instance.load({ coreURL: ffmpegCoreURL, wasmURL: ffmpegWasmURL }, { signal }).then(() => instance);
        ffmpeg = await loading;
        if (disposed || signal?.aborted) {
            ffmpeg.terminate();
            signal?.throwIfAborted();
            throw new DOMException("Export disposed", "AbortError");
        }
        detachAbort();
        const abort = () => {
            aborted = true;
            ffmpeg?.terminate();
        };
        signal?.addEventListener("abort", abort, { once: true });
        detachAbort = () => signal?.removeEventListener("abort", abort);
        return ffmpeg;
    };
    const flushSegment = async (encoder: FFmpeg, signal?: AbortSignal) => {
        if (!pendingFrames) return;
        const name = `segment-${segments.length}.mp4`;
        const args = buildPrevisEncodeArgs({ ...format, pattern: "frame-%06d.png", output: name });
        const status = await encoder.exec([...args.slice(0, -1), "-frames:v", String(pendingFrames), name]);
        signal?.throwIfAborted();
        if (status !== 0) throw new Error("视频编码失败");
        for (let i = 0; i < pendingFrames; i++) await encoder.deleteFile(frameName(i));
        segments.push(name);
        pendingFrames = 0;
    };
    return {
        async writeFrame(index, png, _timestamp, signal) {
            const encoder = await getEncoder(signal);
            const data = new Uint8Array(await png.arrayBuffer());
            signal?.throwIfAborted();
            if (index !== writtenFrames) throw new Error("预演帧顺序错误");
            await encoder.writeFile(frameName(pendingFrames++), data);
            writtenFrames++;
            // Keep at most one second of PNG frames in the browser worker.
            if (pendingFrames >= format.fps) await flushSegment(encoder, signal);
        },
        async encode(options, onProgress, signal) {
            const encoder = await getEncoder(signal);
            const onEncodingProgress = ({ progress }: { progress: number }) => onProgress(progress);
            encoder.on("progress", onEncodingProgress);
            try {
                if (writtenFrames !== options.totalFrames || !writtenFrames) throw new Error("预演帧数量错误");
                await flushSegment(encoder, signal);
                let result = segments[0];
                if (segments.length > 1) {
                    await encoder.writeFile("concat.txt", segments.map((name) => `file '${name}'`).join("\n"));
                    const exitCode = await encoder.exec(["-f", "concat", "-safe", "1", "-i", "concat.txt", "-c", "copy", "-movflags", "+faststart", "previs.mp4"]);
                    signal?.throwIfAborted();
                    if (exitCode !== 0) throw new Error("视频编码失败");
                    result = "previs.mp4";
                }
                const output = await encoder.readFile(result);
                signal?.throwIfAborted();
                if (typeof output === "string" || !output.length) throw new Error("视频编码失败");
                return new Blob([output as BlobPart], { type: "video/mp4" });
            } catch (error) {
                signal?.throwIfAborted();
                throw error;
            } finally {
                encoder.off("progress", onEncodingProgress);
            }
        },
        async dispose() {
            disposed = true;
            detachAbort();
            // 释放整个虚拟文件系统及 PNG 序列，包括失败和取消时已写入的帧。
            if (!aborted) ffmpeg?.terminate();
        },
    };
}
