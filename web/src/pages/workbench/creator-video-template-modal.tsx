import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, ImagePlus, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { authPageURL } from "@/lib/auth-entry";
import { getCreatorClips } from "@/services/api/creator-catalog";
import { useUserStore } from "@/stores/use-user-store";
import { creatorTemplatePath, creatorWorkbenchPath, relatedVideoTemplates } from "./creator-template-links";
import type { DirectoryTemplate } from "./creator-video-directory";

type ReplaceMode = "subject" | "scene" | "both";

const HEAT_LABELS: Record<string, { label: string; hot?: boolean }> = {
    rising: { label: "上升期 🔥", hot: true },
    peak: { label: "巅峰期", hot: true },
    new: { label: "新上线" },
    cooling: { label: "热度回落" },
};

export function heatStageBadge(stage?: string) {
    if (!stage) return null;
    return HEAT_LABELS[stage] ?? null;
}

export function CreatorVideoTemplateModal({ item, allItems, listSearch, onSelect, onClose }: { item: DirectoryTemplate | null; allItems: DirectoryTemplate[]; listSearch: string; onSelect: (id: string) => void; onClose: () => void }) {
    const { t, i18n } = useTranslation();
    const location = useLocation();
    const signedIn = useUserStore((state) => Boolean(state.user));
    const [muted, setMuted] = useState(true);
    const [replaceMode, setReplaceMode] = useState<ReplaceMode>("subject");
    const [selectedClipId, setSelectedClipId] = useState("");
    const [extraDetails, setExtraDetails] = useState("");
    const [photoPreview, setPhotoPreview] = useState<string | null>(null);
    const [photoName, setPhotoName] = useState("");
    const [dragOver, setDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const tool = item?.tool;
    const currentIndex = item ? allItems.findIndex((entry) => entry.tool.id === item.tool.id) : -1;
    const prevItem = currentIndex > 0 ? allItems[currentIndex - 1] : null;
    const nextItem = currentIndex >= 0 && currentIndex < allItems.length - 1 ? allItems[currentIndex + 1] : null;

    const hasLibrary = Boolean(tool?.clipCount);
    const library = useQuery({
        queryKey: ["public-video-template-clips", tool?.id],
        queryFn: ({ signal }) => getCreatorClips(tool!.id, signal),
        enabled: Boolean(tool && hasLibrary),
        staleTime: 300_000,
    });
    const clips = library.data?.clips ?? [];
    const activeClip = (selectedClipId ? clips.find((clip) => clip.id === selectedClipId) : undefined) ?? clips[0];
    const videoSrc = activeClip?.videoUrl || tool?.videoUrl;
    const durationSec = activeClip?.durationMs ? Math.max(1, Math.round(activeClip.durationMs / 100) / 10) : 10;
    const estimatedCredits = Math.round(durationSec * 15);
    const preset = tool?.presets[0];
    const recommendations = tool
        ? relatedVideoTemplates(
              tool,
              allItems.map((entry) => entry.tool),
          )
        : [];
    const badge = heatStageBadge(item?.heatStage);
    const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
    const playsText = item?.plays !== undefined ? t("creator.templateViews", { value: compact(item.plays) }) : "";

    useEffect(() => {
        setSelectedClipId("");
        setExtraDetails("");
        setReplaceMode("subject");
    }, [tool?.id]);

    useEffect(() => {
        return () => {
            if (photoPreview) URL.revokeObjectURL(photoPreview);
        };
    }, [photoPreview]);

    useEffect(() => {
        if (!item) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
            if (event.key === "ArrowLeft" && prevItem) {
                event.preventDefault();
                onSelect(prevItem.tool.id);
            } else if (event.key === "ArrowRight" && nextItem) {
                event.preventDefault();
                onSelect(nextItem.tool.id);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [item, nextItem, onSelect, prevItem]);

    if (!item || !tool) return null;

    const handleFile = (file?: File | null) => {
        if (!file || !file.type.startsWith("image/")) return;
        setPhotoPreview((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(file);
        });
        setPhotoName(file.name);
    };

    const fullPagePath = creatorTemplatePath(tool.id, preset?.id, activeClip?.id);
    const makeTarget = signedIn ? creatorWorkbenchPath(tool, preset?.id, activeClip?.id) : authPageURL("login", fullPagePath);

    const keepItems =
        replaceMode === "subject"
            ? ["原版视频的动作节奏与肢体编排", "镜头运动、光影氛围与原声节奏", "整体构图景别与剪辑节拍"]
            : replaceMode === "scene"
              ? ["原版人物动作轨迹与表演节奏", "人物服装造型与原声音乐", "主体景别与时间线结构"]
              : ["原版镜头的运镜与剪辑节奏", "原版音频与动作动力学轨迹", "视频画面比例与整体节拍"];
    const changeItems =
        replaceMode === "subject"
            ? ["画面主角替换为你上传的人物/宠物照片", "面部神态、服装细节自然贴合原光影", "可叠加自定义补充细节微调风格"]
            : replaceMode === "scene"
              ? ["背景空间替换为你的目标场景参考", "环境光反射与景深按新场景重新匹配", "支持补充天气、时段或美术风格要求"]
              : ["主角形象与背景场景同步按参考图重构", "整体画风、材质与光影重新统一渲染", "保留原片爆款动作节拍的同时焕然一新"];

    const durationFmt = new Intl.NumberFormat(i18n.language, { style: "unit", unit: "second", unitDisplay: "narrow", maximumFractionDigits: 1 });

    return (
        <AppModal open={Boolean(item)} onCancel={onClose} width={1140} centered footer={null} closable={false} rootClassName="vt-preview-modal">
            <div className="vt-modal-shell">
                <div className="vt-modal-topbar">
                    <div className="vt-modal-nav-arrows">
                        <button type="button" disabled={!prevItem} onClick={() => prevItem && onSelect(prevItem.tool.id)} aria-label={t("creator.prevTemplates")} title="上一个模板 (←)">
                            <ChevronLeft size={18} />
                        </button>
                        <button type="button" disabled={!nextItem} onClick={() => nextItem && onSelect(nextItem.tool.id)} aria-label={t("creator.nextTemplates")} title="下一个模板 (→)">
                            <ChevronRight size={18} />
                        </button>
                    </div>
                    <div className="vt-modal-top-actions">
                        <Link to={fullPagePath} state={{ listSearch }} onClick={onClose} className="vt-modal-fullpage">
                            打开完整页面
                            <ArrowUpRight size={15} aria-hidden />
                        </Link>
                        <button type="button" className="vt-modal-close" onClick={onClose} aria-label={t("common.close")}>
                            <X size={18} />
                        </button>
                    </div>
                </div>

                <div className="vt-modal-grid">
                    <div className="vt-modal-media">
                        <div className="vt-modal-player-wrap">
                            {videoSrc && <video key={videoSrc} src={videoSrc} poster={activeClip?.coverUrl || item.cover} autoPlay loop muted={muted} playsInline controls className="vt-modal-video" />}
                            <button type="button" className="vt-modal-mute-btn" onClick={() => setMuted((value) => !value)}>
                                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                                {muted ? "点击开启声音" : "已开启声音"}
                            </button>
                        </div>
                        {clips.length > 0 && (
                            <div className="vt-modal-clips">
                                <div className="vt-modal-clips-head">
                                    <span>参考片段 ({clips.length})</span>
                                    <small>点击切换原版动作片段</small>
                                </div>
                                <div className="vt-modal-clips-strip">
                                    {clips.map((clip) => (
                                        <button key={clip.id} type="button" aria-pressed={clip.id === activeClip?.id} className="vt-detail-clip" onClick={() => setSelectedClipId(clip.id)} title={clip.name}>
                                            <span className="relative block aspect-[9/16] overflow-hidden">
                                                {clip.coverUrl && <img alt="" src={clip.coverUrl} loading="lazy" className="size-full object-cover" />}
                                                {clip.durationMs > 0 && <span className="absolute inset-x-0 bottom-0 bg-black/65 px-0.5 text-center text-[10px] text-white">{durationFmt.format(clip.durationMs / 1000)}</span>}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="vt-modal-config">
                        <div className="vt-modal-meta-row">
                            {badge && <span className={badge.hot ? "vt-stage-pill is-hot" : "vt-stage-pill"}>{badge.label}</span>}
                            {playsText && <span className="vt-modal-plays">{playsText}</span>}
                        </div>
                        <h2>{item.title}</h2>
                        {tool.subtitle && <p className="vt-modal-subtitle">{tool.subtitle}</p>}

                        <div className="vt-modal-field">
                            <span className="vt-modal-label">替换什么</span>
                            <div className="vt-replace-segment" role="radiogroup" aria-label="替换什么">
                                {(
                                    [
                                        ["subject", "人物"],
                                        ["scene", "背景场景"],
                                        ["both", "人物和场景"],
                                    ] as const
                                ).map(([value, label]) => (
                                    <button key={value} type="button" role="radio" aria-checked={replaceMode === value} className={replaceMode === value ? "is-active" : ""} onClick={() => setReplaceMode(value)}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="vt-modal-field">
                            <span className="vt-modal-label">你的照片</span>
                            <div
                                className={`vt-upload-dropzone${dragOver ? " is-dragover" : ""}`}
                                onClick={() => fileInputRef.current?.click()}
                                onDragOver={(event) => {
                                    event.preventDefault();
                                    setDragOver(true);
                                }}
                                onDragLeave={() => setDragOver(false)}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    setDragOver(false);
                                    handleFile(event.dataTransfer.files?.[0]);
                                }}
                            >
                                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(event) => handleFile(event.target.files?.[0])} />
                                {photoPreview ? (
                                    <div className="vt-upload-preview">
                                        <img src={photoPreview} alt={photoName || "已上传参考图"} />
                                        <div className="vt-upload-preview-info">
                                            <strong>{photoName || "参考照片已就绪"}</strong>
                                            <span>点击更换照片，进入工作台后自动延续模板参数</span>
                                        </div>
                                        <button
                                            type="button"
                                            className="vt-upload-clear"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setPhotoPreview(null);
                                                setPhotoName("");
                                            }}
                                        >
                                            <X size={14} />
                                        </button>
                                    </div>
                                ) : (
                                    <div className="vt-upload-placeholder">
                                        <ImagePlus size={20} aria-hidden />
                                        <strong>点击或拖拽照片到此处</strong>
                                        <span>支持人像、宠物或场景参考图（JPG / PNG / WebP）</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="vt-modal-field">
                            <div className="flex items-center justify-between">
                                <span className="vt-modal-label">补充细节（可选）</span>
                                <small className="text-xs opacity-60">{extraDetails.length}/200</small>
                            </div>
                            <textarea className="vt-modal-textarea" maxLength={200} rows={2} value={extraDetails} onChange={(event) => setExtraDetails(event.target.value)} placeholder="例如：保持暖色电影光效、穿着汉服或保持自然表情..." />
                        </div>

                        <div className="vt-modal-cta-wrap">
                            <Link to={makeTarget} state={{ returnTo: location.pathname + location.search, returnState: { listSearch } }} onClick={onClose} className="vt-modal-cta">
                                <Sparkles size={16} aria-hidden />
                                <span>制作我的同款视频 · 约 {estimatedCredits} 积分</span>
                            </Link>
                            <p className="vt-modal-cta-note">参考按 15 积分/秒 × {durationSec} 秒估算 · 生成失败自动退还积分</p>
                        </div>

                        <dl className="vt-modal-specs">
                            <div>
                                <dt>输出清晰度</dt>
                                <dd>720p / 1080p</dd>
                            </div>
                            <div>
                                <dt>原片时长</dt>
                                <dd>{durationFmt.format(durationSec)}</dd>
                            </div>
                            <div>
                                <dt>所需照片</dt>
                                <dd>1 张</dd>
                            </div>
                            <div>
                                <dt>声音处理</dt>
                                <dd>保留原声</dd>
                            </div>
                        </dl>
                    </div>
                </div>

                <div className="vt-modal-extra">
                    <section className="vt-modal-steps">
                        <h3>3 步制作你的同款短片</h3>
                        <ol>
                            <li>
                                <span>01</span>
                                <strong>上传你的照片</strong>
                                <p>放入人物、朋友或萌宠正面清晰照片</p>
                            </li>
                            <li>
                                <span>02</span>
                                <strong>匹配原版视频</strong>
                                <p>系统自动提取原版动作、运镜与音乐节拍</p>
                            </li>
                            <li>
                                <span>03</span>
                                <strong>生成我的视频</strong>
                                <p>几分钟即可导出可直接发布的高清同款短片</p>
                            </li>
                        </ol>
                    </section>

                    <section className="vt-modal-compare">
                        <div className="vt-compare-card">
                            <h4>保留不变</h4>
                            <ul>
                                {keepItems.map((line) => (
                                    <li key={line}>
                                        <Check size={14} aria-hidden />
                                        <span>{line}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="vt-compare-card">
                            <h4>会改变的</h4>
                            <ul>
                                {changeItems.map((line) => (
                                    <li key={line}>
                                        <Sparkles size={14} aria-hidden />
                                        <span>{line}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </section>

                    {recommendations.length > 0 && (
                        <section className="vt-modal-related">
                            <h3>同款推荐</h3>
                            <div className="vt-modal-related-grid">
                                {recommendations.map((related) => (
                                    <button key={related.id} type="button" className="vt-tile" onClick={() => onSelect(related.id)}>
                                        {related.coverUrl && <img src={related.coverUrl} alt="" loading="lazy" />}
                                        <span className="vt-tile-caption">
                                            <span className="vt-tile-text">
                                                <strong>{related.templateTitle || related.name}</strong>
                                            </span>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </section>
                    )}
                </div>
            </div>
        </AppModal>
    );
}
