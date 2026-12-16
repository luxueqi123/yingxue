import { App, Button, Input, Skeleton } from "antd";
import { AlertTriangle, Archive, BadgeCheck, Circle, ExternalLink, History, RefreshCw, RotateCcw, ServerCog, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { checkSystemUpdate, getSystemUpdateStatus, rollbackSystemUpdate, startSystemUpdate, type SystemUpdateStatus, type UpdatePhase } from "@/services/api/system-update";
import { AdminPageFrame } from "../components/admin-shell";
import { AdminStatusBadge, SettingsSectionCard } from "../components/admin-ui";
import { SystemUpdateSourcesPanel } from "./components/system-update-sources";

const activePhases = new Set<UpdatePhase>(["checking", "preflight", "backing_up", "pulling", "warming", "draining", "migrating", "switching", "verifying", "rolling_back"]);

const phaseLabels: Record<UpdatePhase, string> = {
    idle: "等待检查",
    checking: "正在检查",
    ready: "可更新",
    no_update: "已是最新",
    waiting_release: "等待安装包",
    preflight: "前置检查",
    backing_up: "正在备份",
    pulling: "拉取镜像",
    warming: "准备新版",
    draining: "停止旧服务",
    migrating: "迁移数据库",
    switching: "切换版本",
    verifying: "健康验证",
    succeeded: "更新成功",
    rolling_back: "正在回退",
    rolled_back: "已回退",
    failed: "更新失败",
    manual_intervention: "需人工介入",
};

export default function SystemUpdatePage() {
    const { message, modal } = App.useApp();
    const [status, setStatus] = useState<SystemUpdateStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [checking, setChecking] = useState(false);
    const [starting, setStarting] = useState(false);
    const [reconnecting, setReconnecting] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [sourceDirty, setSourceDirty] = useState(false);
    const [sourceBusy, setSourceBusy] = useState(false);
    const mountedRef = useRef(true);

    const load = useCallback(
        async (initial = false, signal?: AbortSignal) => {
            if (initial) setLoading(true);
            try {
                const next = await getSystemUpdateStatus(signal);
                if (!mountedRef.current || signal?.aborted) return;
                setStatus(next);
                setLoadError("");
                setReconnecting(false);
                if (initial) setLoading(false);
                if (initial && next.connected && !activePhases.has(next.operation.phase) && next.sourceProbe?.status !== "running" && next.operation.phase !== "manual_intervention") {
                    setChecking(true);
                    setStatus({ ...next, updateAvailable: false });
                    const checked = await checkSystemUpdate();
                    if (mountedRef.current) setStatus(checked);
                }
            } catch (error) {
                if (!mountedRef.current || signal?.aborted) return;
                const errorMessage = error instanceof Error ? error.message : "读取系统更新状态失败";
                setLoadError(errorMessage);
                if (status && activePhases.has(status.operation.phase)) setReconnecting(true);
            } finally {
                if (mountedRef.current && initial) {
                    setLoading(false);
                    setChecking(false);
                }
            }
        },
        [status],
    );

    useEffect(() => {
        mountedRef.current = true;
        void load(true);
        return () => {
            mountedRef.current = false;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!status || (!activePhases.has(status.operation.phase) && status.sourceProbe?.status !== "running")) return;
        // 后台标签可能被冻结。回到前台时只读进度，不重新检查或启动更新。
        let pending: AbortController | undefined;
        const poll = async () => {
            if (document.hidden || pending) return;
            const request = new AbortController();
            pending = request;
            try {
                await load(false, request.signal);
            } finally {
                if (pending === request) pending = undefined;
            }
        };
        const onVisibilityChange = () => {
            if (document.hidden) {
                pending?.abort();
                pending = undefined;
            } else {
                void poll();
            }
        };
        const timer = window.setInterval(() => void poll(), 2500);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            pending?.abort();
        };
    }, [load, status]);

    const operationActive = Boolean(status && (activePhases.has(status.operation.phase) || status.sourceProbe?.status === "running")) || sourceBusy;
    const blockingCheck = status?.checks.find((check) => check.blocking && check.status === "failed");
    const waitingForRelease = status?.operation.phase === "waiting_release";
    const syncRunsURL = waitingForRelease && status?.upstreamVersion && /^[\w.-]+\/[\w.-]+$/.test(status.repository) ? `https://github.com/${status.repository}/actions/workflows/sync-upstream-release.yml` : undefined;
    const installStatus = !status?.connected
        ? "请先恢复与更新器的连接。"
        : sourceDirty
          ? "保存更新来源后，请重新检查版本。"
          : waitingForRelease
            ? `映雪TV 暂无对应上游 ${status?.upstreamVersion || "新版"} 的可安装版本。`
            : blockingCheck
              ? `${blockingCheck.label}未通过。`
              : status?.operation.phase === "no_update"
                ? "当前已安装最新可用版本。"
                : status?.rolling
                  ? "新版通过检查后切换，期间可继续使用网站。"
                  : "更新切换期间，站点会暂时不可用。";

    const requestCheck = useCallback(
        async (notify = true) => {
            setChecking(true);
            try {
                const next = await checkSystemUpdate();
                if (!mountedRef.current) return;
                setStatus(next);
                setLoadError("");
                if (notify) {
                    if (next.operation.phase === "waiting_release") message.info("已发现上游新版，映雪TV 安装包尚未发布");
                    else message.success(next.updateAvailable ? `发现新版本 ${next.latestRelease?.version}` : "当前已是最新版本");
                }
            } catch (error) {
                if (!mountedRef.current) return;
                message.error(error instanceof Error ? error.message : "检查更新失败");
                await load(false);
            } finally {
                if (mountedRef.current) setChecking(false);
            }
        },
        [load, message],
    );

    useEffect(() => {
        if (status?.operation.phase !== "waiting_release" || operationActive || starting || checking || sourceDirty) return;
        let timer: number;
        const schedule = () => {
            window.clearTimeout(timer);
            if (document.visibilityState === "visible") timer = window.setTimeout(() => void requestCheck(false), 10 * 60_000);
        };
        schedule();
        document.addEventListener("visibilitychange", schedule);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener("visibilitychange", schedule);
        };
    }, [checking, operationActive, requestCheck, sourceDirty, starting, status?.operation.phase]);

    const requestStart = async () => {
        if (!status?.latestRelease || !status.updateAvailable || starting || operationActive || checking || sourceDirty || blockingCheck) return;
        setStarting(true);
        try {
            const next = await startSystemUpdate(status.latestRelease.version);
            setStatus(next);
            message.success(`更新任务已启动，目标版本 ${status.latestRelease.version}`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "无法开始更新");
            await load(false);
        } finally {
            setStarting(false);
        }
    };

    const requestRollback = () => {
        if (!status?.rollbackVersion) return;
        let reason = "";
        modal.confirm({
            title: `回退到 ${status.rollbackVersion}？`,
            width: 520,
            content: (
                <div className="space-y-3">
                    <p className="text-sm text-foreground/65">{status.rolling ? "回退会切回上一应用版本，保留写入数据库的内容。" : "回退会停止当前服务、恢复最近一次已校验数据库备份并重新启动旧镜像。请先确认备份时间与业务影响。"}</p>
                    <Input.TextArea rows={3} maxLength={300} showCount placeholder="填写回退原因（必填）" onChange={(event) => (reason = event.target.value)} />
                </div>
            ),
            okText: "开始回退",
            okButtonProps: { danger: true },
            cancelText: "取消",
            onOk: async () => {
                if (!reason.trim()) {
                    message.warning("请填写回退原因");
                    throw new Error("rollback reason required");
                }
                const next = await rollbackSystemUpdate(reason.trim());
                setStatus(next);
                message.success("回退任务已启动");
            },
        });
    };

    if (loading) {
        return (
            <AdminPageFrame title="系统更新" description="检查发布版本，并在备份、迁移和健康验证保护下完成在线更新。" scroll>
                <div className="admin-settings-stack admin-system-update">
                    <Skeleton active paragraph={{ rows: 12 }} />
                </div>
            </AdminPageFrame>
        );
    }

    return (
        <AdminPageFrame
            title="系统更新"
            description="检查 GitHub Release，并在完成备份、迁移和健康验证后切换版本。"
            scroll
            actions={
                <Button icon={<RefreshCw className="size-4" />} loading={checking} disabled={operationActive || sourceDirty || starting} onClick={() => void requestCheck()}>
                    检查更新
                </Button>
            }
        >
            <div className="admin-settings-stack admin-system-update">
                {loadError && !reconnecting ? <UpdateAlert tone="error" title="无法读取更新状态" detail={loadError} /> : null}
                {!status?.supported ? <UpdateAlert tone="warning" title="当前部署不支持后台在线更新" detail="请先在服务器安装 Host Updater，并重建 backend 容器挂载 Unix Socket。此状态下不会执行任何更新操作。" /> : null}
                {reconnecting ? <UpdateAlert tone="warning" title="服务正在切换，等待重新连接" detail="更新器运行在宿主机，后台页面暂时断线不会中止更新。连接恢复后会继续显示最终结果。" /> : null}
                {status?.operation.phase === "manual_intervention" ? (
                    <UpdateAlert
                        tone="error"
                        title={status.operation.rollbackError ? "自动回退未完成，需要人工介入" : "应用已更新，Host Updater 需要人工处理"}
                        detail={status.operation.rollbackError || status.operation.error || "请检查 Host Updater 和容器日志。"}
                    />
                ) : null}

                <SystemUpdateSourcesPanel status={status} busy={operationActive || checking || starting} onStatusChange={setStatus} onDirtyChange={setSourceDirty} onBusyChange={setSourceBusy} />

                <div className="admin-system-update-grid">
                    <SettingsSectionCard
                        className="admin-system-update-release"
                        layout="stacked"
                        icon={<ServerCog className="size-4" />}
                        title="可用版本"
                        status={<PhaseBadge phase={status?.operation.phase ?? "idle"} />}
                        footer={
                            <>
                                <span id="system-update-availability" className="text-xs leading-5 text-foreground/65">
                                    {installStatus}
                                    {syncRunsURL ? (
                                        <a className="ml-2 underline" href={syncRunsURL} target="_blank" rel="noreferrer">
                                            查看上游同步记录
                                        </a>
                                    ) : null}
                                </span>
                                <Button
                                    type="primary"
                                    loading={starting}
                                    disabled={!status?.connected || !status.updateAvailable || operationActive || checking || sourceDirty || Boolean(blockingCheck)}
                                    aria-describedby="system-update-availability"
                                    onClick={() => void requestStart()}
                                >
                                    一键更新
                                </Button>
                            </>
                        }
                    >
                        <div className="admin-system-update-release-body">
                            <div className="admin-system-update-versions">
                                <div>
                                    <span>当前运行</span>
                                    <strong>{status?.currentVersion || "未识别"}</strong>
                                    {status?.currentVersion && !isReleaseVersion(status.currentVersion) ? <AdminStatusBadge label="非正式版本" tone="warning" /> : null}
                                </div>
                                {status?.upstreamVersion ? (
                                    <div>
                                        <span>影策稳定版</span>
                                        <strong>{status.upstreamVersion}</strong>
                                    </div>
                                ) : null}
                                <div>
                                    <span>最新发布</span>
                                    <strong>{status?.latestRelease?.version || (waitingForRelease ? "尚无安装包" : "尚未检查")}</strong>
                                    {status?.latestRelease?.prerelease ? <AdminStatusBadge label="预览版" tone="warning" /> : null}
                                    {status?.updateAvailable ? <AdminStatusBadge label="可更新" tone="success" /> : null}
                                </div>
                            </div>
                            {status?.updateAvailable && status.latestRelease ? (
                                <p className="admin-system-update-hint">
                                    {isReleaseVersion(status.currentVersion) ? `可以从 ${status.currentVersion} 更新到 ${status.latestRelease.version}。` : `一键更新会将当前版本 ${status.currentVersion} 切换到 ${status.latestRelease.version}。`}
                                </p>
                            ) : null}
                            <dl className="admin-system-update-facts">
                                <dt>部署方式</dt>
                                <dd>{status?.deployment || "未知"}</dd>
                                <dt>发布时间</dt>
                                <dd>{formatDate(status?.latestRelease?.publishedAt)}</dd>
                                <dt>代码仓库</dt>
                                <dd>{status?.repository || "ddcat-ai/open-ai-canvas"}</dd>
                            </dl>
                            {status?.latestRelease ? (
                                <div className="admin-system-update-notes">
                                    <div className="flex items-center justify-between gap-3">
                                        <h3>更新日志</h3>
                                        <a href={status.latestRelease.url} target="_blank" rel="noreferrer">
                                            查看 Release <ExternalLink className="size-3" />
                                        </a>
                                    </div>
                                    <pre>{status.latestRelease.body || "本版本未填写更新日志。"}</pre>
                                </div>
                            ) : null}
                        </div>
                    </SettingsSectionCard>

                    <SettingsSectionCard
                        layout="stacked"
                        icon={<ShieldCheck className="size-4" />}
                        title="更新前检查"
                        description="所有阻断项通过后才允许切换服务。"
                        status={{ label: status?.connected ? "更新器已连接" : "更新器未连接", color: status?.connected ? "success" : "error" }}
                    >
                        <div className="admin-system-update-checks">
                            {(status?.checks || []).map((check) => (
                                <UpdateCheckRow key={check.key} check={check} />
                            ))}
                        </div>
                    </SettingsSectionCard>
                </div>

                <SettingsSectionCard layout="stacked" icon={<History className="size-4" />} title="更新进度" description="操作状态和日志由宿主机持久化，服务重启后仍可读取。" status={<PhaseBadge phase={status?.operation.phase ?? "idle"} />}>
                    <div className="admin-system-update-progress">
                        {status?.operation.error ? <UpdateAlert tone="error" title="本次操作失败" detail={status.operation.error} compact /> : null}
                        {(status?.operation.logs || []).length ? (
                            <ol>
                                {status?.operation.logs.map((entry, index) => (
                                    <li key={`${entry.at}-${index}`}>
                                        <span className="admin-system-update-dot" data-active={index === status.operation.logs.length - 1} />
                                        <div>
                                            <strong>{phaseLabels[entry.phase]}</strong>
                                            <p>{entry.message}</p>
                                        </div>
                                        <time>{formatTime(entry.at)}</time>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="admin-system-update-empty">检查更新后，这里会显示完整操作记录。</p>
                        )}
                    </div>
                </SettingsSectionCard>

                <SettingsSectionCard
                    layout="stacked"
                    icon={<Archive className="size-4" />}
                    title="备份与回退"
                    description="只使用最近一次通过 ZIP 结构与 SHA-256 校验的备份。"
                    status={{ label: status?.lastBackup ? "备份已校验" : "暂无备份", color: status?.lastBackup ? "success" : "warning" }}
                    footer={
                        <>
                            <span className="text-xs text-foreground/50">人工回退同样会执行停服、数据库恢复、旧镜像启动和健康验证。</span>
                            <Button danger icon={<RotateCcw className="size-4" />} disabled={!status?.rollbackVersion || operationActive || !status?.connected} onClick={requestRollback}>
                                回退到上一版本
                            </Button>
                        </>
                    }
                >
                    <div className="admin-system-update-backup">
                        {status?.lastBackup ? (
                            <dl>
                                <dt>备份编号</dt>
                                <dd>{status.lastBackup.id}</dd>
                                <dt>来源版本</dt>
                                <dd>{status.lastBackup.version}</dd>
                                <dt>创建时间</dt>
                                <dd>{formatDate(status.lastBackup.createdAt)}</dd>
                                <dt>文件大小</dt>
                                <dd>{formatBytes(status.lastBackup.size)}</dd>
                                <dt>SHA-256</dt>
                                <dd className="admin-monospace">{status.lastBackup.checksum}</dd>
                            </dl>
                        ) : (
                            <p>首次开始更新时会自动创建数据库与数据目录 ZIP；备份失败将直接中止更新。</p>
                        )}
                    </div>
                </SettingsSectionCard>
            </div>
        </AdminPageFrame>
    );
}

function PhaseBadge({ phase }: { phase: UpdatePhase }) {
    const tone = phase === "succeeded" || phase === "ready" ? "success" : phase === "failed" || phase === "manual_intervention" ? "error" : phase === "rolling_back" || phase === "rolled_back" ? "warning" : activePhases.has(phase) ? "info" : "neutral";
    return <AdminStatusBadge label={phaseLabels[phase]} tone={tone} />;
}

function UpdateCheckRow({ check }: { check: SystemUpdateStatus["checks"][number] }) {
    const Icon = check.status === "passed" ? BadgeCheck : check.status === "failed" ? AlertTriangle : Circle;
    return (
        <div className="admin-system-update-check-row" data-status={check.status}>
            <Icon className="size-4" />
            <div>
                <strong>{check.label}</strong>
                <p>{check.detail || "等待执行"}</p>
            </div>
            <span>{check.status === "passed" ? "通过" : check.status === "failed" ? "失败" : "待执行"}</span>
        </div>
    );
}

function UpdateAlert({ tone, title, detail, compact = false }: { tone: "warning" | "error"; title: string; detail: string; compact?: boolean }) {
    return (
        <div className={`admin-system-update-alert${compact ? " is-compact" : ""}`} data-tone={tone} role="alert">
            <AlertTriangle className="size-4" />
            <div>
                <strong>{title}</strong>
                <p>{detail}</p>
            </div>
        </div>
    );
}

function formatDate(value?: string) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

function formatTime(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("zh-CN", { hour12: false });
}

function formatBytes(value: number) {
    if (!Number.isFinite(value) || value <= 0) return "—";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    return `${(value / 1024 ** index).toFixed(index > 1 ? 2 : 0)} ${units[index]}`;
}

function isReleaseVersion(value?: string) {
    return Boolean(value && /^v?\d+\.\d+\.\d+/.test(value));
}
