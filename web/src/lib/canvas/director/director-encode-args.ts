export function previsExportDuration(totalFrames: number, fps: number) {
    if (!Number.isInteger(totalFrames) || totalFrames < 0 || !Number.isFinite(fps) || fps <= 0) throw new RangeError("Invalid previs frame count or fps");
    // 最后一帧时间是 (totalFrames - 1) / fps；它还要显示一帧，不能当作总时长。
    return totalFrames / fps;
}

export function buildPrevisEncodeArgs({ fps, width, height, pattern, output }: { fps: number; width: number; height: number; pattern: string; output: string }): string[] {
    previsExportDuration(0, fps);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) throw new RangeError("Invalid previs dimensions");
    const size = `${Math.floor(width / 2) * 2}:${Math.floor(height / 2) * 2}`;
    return [
        "-framerate",
        String(fps),
        "-start_number",
        "0",
        "-i",
        pattern,
        "-an",
        "-vf",
        `scale=${size}`,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-r",
        String(fps),
        "-threads",
        "1",
        "-movflags",
        "+faststart",
        output,
    ];
}
