import { App, Button, Segmented } from "antd";
import { ArrowRight, Check, CodeXml, Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import { authPageURL } from "@/lib/auth-entry";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";

type ClientKey = "Claude Code" | "Codex" | "Cursor" | "other";

export function McpQuickConnectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const brand = useAppearanceStore((state) => state.appearance.brandName);
    const userId = useUserStore((state) => state.user?.id);
    const [client, setClient] = useState<ClientKey>("Claude Code");
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    const endpoint = typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";
    const windows = typeof navigator !== "undefined" && navigator.userAgent.includes("Windows");
    const commands: Record<ClientKey, string> = {
        "Claude Code": `claude mcp add --transport http yingxue ${endpoint} --header "Authorization: Bearer ${windows ? "$env:YINGXUE_API_KEY" : "$YINGXUE_API_KEY"}"`,
        Codex: `codex mcp add yingxue --url ${endpoint} --bearer-token-env-var YINGXUE_API_KEY`,
        Cursor: JSON.stringify({ mcpServers: { yingxue: { url: endpoint, headers: { Authorization: "Bearer ${env:YINGXUE_API_KEY}" } } } }, null, 2),
        other: JSON.stringify({ transport: "streamable-http", url: endpoint, headers: { Authorization: "Bearer <YINGXUE_API_KEY>" } }, null, 2),
    };
    const keyTarget = userId ? "/mcp#creator-api-keys" : authPageURL("login", "/mcp#creator-api-keys");

    const copyText = async (value: string, key: string) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopiedKey(key);
            message.success(t("creator.copied"));
            window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1800);
        } catch (error) {
            message.error((error as Error).message);
        }
    };

    return (
        <AppModal
            open={open}
            onCancel={onClose}
            width={680}
            centered
            footer={null}
            title={
                <div className="flex items-center gap-2.5">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <CodeXml className="size-4" aria-hidden />
                    </span>
                    <div>
                        <div className="text-base font-semibold leading-tight">让 AI Agent 帮你做片 · MCP / API</div>
                        <div className="mt-0.5 text-xs font-normal text-foreground/60">通过 Streamable HTTP 将 {brand} 接入 Claude Code、Codex、Cursor 等任意 Agent 客户端</div>
                    </div>
                </div>
            }
        >
            <div className="space-y-4 pt-2">
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-foreground/65">
                        <span>MCP / Streamable HTTP 端点</span>
                        <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-foreground/75 transition-colors hover:bg-surface-hover hover:text-foreground"
                            onClick={() => void copyText(endpoint, "endpoint")}
                        >
                            {copiedKey === "endpoint" ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                            {copiedKey === "endpoint" ? t("creator.copied") : t("creator.copy")}
                        </button>
                    </div>
                    <pre className="overflow-x-auto rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5 font-mono text-xs text-foreground">
                        <code>{endpoint}</code>
                    </pre>
                </div>

                <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">选择你的 AI 客户端</span>
                        <Segmented<ClientKey>
                            value={client}
                            onChange={setClient}
                            options={[
                                { value: "Claude Code", label: "Claude Code" },
                                { value: "Codex", label: "Codex" },
                                { value: "Cursor", label: "Cursor" },
                                { value: "other", label: t("creator.mcpOther") },
                            ]}
                        />
                    </div>
                    <div className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
                        <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2 text-xs text-foreground/65">
                            <span>{client === "other" ? "Streamable HTTP JSON" : `${client} 配置命令`}</span>
                            <Button size="small" icon={copiedKey === "command" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} onClick={() => void copyText(commands[client], "command")}>
                                {copiedKey === "command" ? t("creator.copied") : t("creator.copy")}
                            </Button>
                        </div>
                        <pre className="m-0 max-h-48 overflow-auto p-3.5 font-mono text-xs leading-relaxed text-foreground">
                            <code>{commands[client]}</code>
                        </pre>
                    </div>
                </div>

                <ol className="grid gap-2 rounded-xl border border-border/80 bg-surface-subtle/60 p-3.5 text-xs text-foreground/75 sm:grid-cols-3">
                    <li className="flex items-start gap-2">
                        <span className="font-semibold text-foreground">①</span>
                        <span>创建个人 API 密钥并按需设置消费上限</span>
                    </li>
                    <li className="flex items-start gap-2">
                        <span className="font-semibold text-foreground">②</span>
                        <span>复制上方命令或 JSON 粘贴到终端 / 配置文件</span>
                    </li>
                    <li className="flex items-start gap-2">
                        <span className="font-semibold text-foreground">③</span>
                        <span>直接对话拆剧本、搭画布、批量生成并导出成片</span>
                    </li>
                </ol>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <Link to={keyTarget} onClick={onClose} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">
                        <KeyRound className="size-4" aria-hidden />
                        {userId ? "管理 / 获取 API 密钥" : "登录获取 API 密钥"}
                    </Link>
                    <Link
                        to="/mcp#creator-mcp-capabilities"
                        onClick={onClose}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-surface-hover hover:text-foreground"
                    >
                        查看能做什么
                        <ArrowRight className="size-4" aria-hidden />
                    </Link>
                </div>
            </div>
        </AppModal>
    );
}
