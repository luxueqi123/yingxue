import { useQuery } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Input, InputNumber, Popconfirm, Segmented } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { authPageURL } from "@/lib/auth-entry";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";
import { createCreatorKey, listCreatorKeys, revokeCreatorKey, updateCreatorKey, type CreatorKeyPermissions, type CreatorKey } from "@/services/api/creator-access";
import "./creator-access-page.css";

function AccessKeys({ userId }: { userId: string }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const keys = useQuery({ queryKey: ["creator-keys", userId], queryFn: ({ signal }) => listCreatorKeys(signal) });
    const [editing, setEditing] = useState("");
    const [name, setName] = useState("");
    const [editCanvas, setEditCanvas] = useState(false);
    const [generate, setGenerate] = useState(false);
    const [produce, setProduce] = useState(false);
    const [limit, setLimit] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [token, setToken] = useState("");
    function edit(row?: CreatorKey) {
        setEditing(row?.id ?? "");
        setName(row?.name ?? "");
        setEditCanvas(Boolean(row?.editCanvas));
        setGenerate(Boolean(row?.generate));
        setProduce(Boolean(row?.produce));
        setLimit(row?.limitMicrocredits == null ? null : row.limitMicrocredits / 1_000_000);
        setToken("");
    }
    async function save() {
        if (busy || !name.trim()) return;
        setBusy(true);
        const input: CreatorKeyPermissions = { name: name.trim(), editCanvas, generate, produce, limitMicrocredits: limit == null ? null : Math.round(limit * 1_000_000) };
        try {
            if (editing) {
                await updateCreatorKey(editing, input);
                edit();
            } else {
                const result = await createCreatorKey(input);
                edit();
                setToken(result.token);
            }
            await keys.refetch();
        } catch (error) {
            message.error((error as Error).message);
        } finally {
            setBusy(false);
        }
    }
    async function revoke(id: string) {
        setBusy(true);
        try {
            await revokeCreatorKey(id);
            if (editing === id) edit();
            setToken("");
            await keys.refetch();
        } catch (error) {
            message.error((error as Error).message);
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="space-y-4">
            <h2 className="text-lg font-semibold">{t("creator.apiKeys")}</h2>
            {keys.error && <Alert type="error" title={keys.error.message} action={<Button onClick={() => void keys.refetch()}>{t("common.retry")}</Button>} />}
            {keys.data?.items.map((k) => (
                <div key={k.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3">
                    <div>
                        <strong>{k.name}</strong>
                        <div>
                            {t("creator.creditAmount", { amount: k.spentMicrocredits / 1_000_000 })} / {k.limitMicrocredits == null ? "∞" : t("creator.creditAmount", { amount: k.limitMicrocredits / 1_000_000 })}
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <Button onClick={() => edit(k)}>{t("creator.edit")}</Button>
                        <Popconfirm title={t("creator.revoke")} onConfirm={() => revoke(k.id)}>
                            <Button danger disabled={busy}>
                                {t("creator.revoke")}
                            </Button>
                        </Popconfirm>
                    </div>
                </div>
            ))}
            <form
                className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface p-4"
                onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                }}
            >
                <Input aria-label={t("creator.keyName")} className="!max-w-64" placeholder={t("creator.keyName")} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                <Checkbox checked={editCanvas} onChange={(e) => setEditCanvas(e.target.checked)}>
                    {t("creator.editCanvas")}
                </Checkbox>
                <Checkbox checked={generate} onChange={(e) => setGenerate(e.target.checked)}>
                    {t("creator.generateMedia")}
                </Checkbox>
                <Checkbox checked={produce} onChange={(e) => setProduce(e.target.checked)}>
                    {t("creator.production")}
                </Checkbox>
                {generate && (
                    <label>
                        {t("creator.spendCap")} <InputNumber value={limit} min={0} max={100_000_000} precision={2} placeholder="∞" onChange={setLimit} />
                    </label>
                )}
                <Button type="primary" htmlType="submit" loading={busy} disabled={!name.trim()}>
                    {t(editing ? "common.save" : "creator.newKey")}
                </Button>
                {editing && <Button onClick={() => edit()}>{t("common.cancel")}</Button>}
            </form>
            {token && (
                <div className="space-y-2 rounded-xl border border-border p-4">
                    <label>
                        {t("creator.once")}
                        <Input.Password value={token} readOnly autoComplete="off" />
                    </label>
                    <Button
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(token);
                                message.success(t("creator.copied"));
                            } catch (error) {
                                message.error((error as Error).message);
                            }
                        }}
                    >
                        {t("creator.copy")}
                    </Button>{" "}
                    <Button onClick={() => setToken("")}>{t("common.close")}</Button>
                </div>
            )}
        </section>
    );
}

export default function CreatorAccessPage() {
    const available = useUserStore((state) => state.features.creatorMcpEnabled);
    return available ? <CreatorAccessContent /> : <Navigate to="/home" replace />;
}

function CreatorAccessContent() {
    const { t } = useTranslation();
    const brand = useAppearanceStore((s) => s.appearance.brandName);
    const userId = useUserStore((s) => s.user?.id);
    const [client, setClient] = useState("Claude Code");
    const { message } = App.useApp();
    const endpoint = window.location.origin + "/api/mcp";
    const keyLink = userId ? "#creator-api-keys" : authPageURL("login", "/mcp#creator-api-keys");
    const windows = navigator.userAgent.includes("Windows");
    const shellKey = windows ? '$env:YINGXUE_API_KEY = "<YINGXUE_API_KEY>"' : 'export YINGXUE_API_KEY="<YINGXUE_API_KEY>"';
    const commands: Record<string, string> = {
        "Claude Code": `claude mcp add --transport http yingxue ${endpoint} --header "Authorization: Bearer ${windows ? "$env:YINGXUE_API_KEY" : "$YINGXUE_API_KEY"}"`,
        Codex: `codex mcp add yingxue --url ${endpoint} --bearer-token-env-var YINGXUE_API_KEY`,
        Cursor: JSON.stringify({ mcpServers: { yingxue: { url: endpoint, headers: { Authorization: "Bearer ${env:YINGXUE_API_KEY}" } } } }, null, 2),
        other: JSON.stringify({ transport: "streamable-http", url: endpoint, headers: { Authorization: "Bearer <YINGXUE_API_KEY>" } }, null, 2),
    };
    const toolGroups = [
        ["creator.mcpScript", "create_project"],
        ["creator.mcpStoryboard", "apply_canvas_operations", "agent_start"],
        ["creator.mcpCharacters", "list_models", "quote_media", "generate_media"],
        ["creator.mcpBatch", "list_tools_catalog", "generate_media", "get_task"],
        ["creator.mcpWorkflow", "list_canvases", "get_canvas", "apply_canvas_operations"],
        ["creator.mcpRender", "render_timeline", "get_task"],
    ] as const;
    const examples = [
        ["creator.mcpScript", "creator.mcpPromptScript", "create_project"],
        ["creator.mcpCharacters", "creator.mcpPromptQuote", "list_models → quote_media"],
        ["creator.mcpWorkflow", "creator.mcpPromptReview", "list_canvases → get_canvas"],
    ] as const;
    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t("creator.copied"));
        } catch (error) {
            message.error((error as Error).message);
        }
    };
    return (
        <WorkspacePage className="creator-mcp-shell">
            <div className="creator-mcp-page">
                <header className="space-y-3">
                    <h1>{t("creator.mcpServerTitle")}</h1>
                    <p>
                        {brand} · {t("creator.mcpLead")}
                    </p>
                    <span className="creator-mcp-code-label">MCP / Streamable HTTP</span>
                    <div className="creator-mcp-code-row">
                        <pre tabIndex={0}>
                            <code>{endpoint}</code>
                        </pre>
                        <button type="button" onClick={() => void copy(endpoint)}>
                            {t("creator.copy")}
                        </button>
                    </div>
                </header>

                <section className="creator-mcp-command">
                    <div className="creator-mcp-command-heading">
                        <h2>{t("creator.mcpCommandTitle")}</h2>
                        <Segmented
                            className="creator-mcp-clients"
                            value={client}
                            onChange={setClient}
                            options={Object.keys(commands).map((value) => ({ value, label: value === "other" ? t("creator.mcpOther") : value }))}
                            aria-label={t("creator.mcpConfiguration")}
                        />
                    </div>
                    <div className="creator-mcp-code-row">
                        <pre tabIndex={0}>
                            <code>{commands[client]}</code>
                        </pre>
                        <button type="button" onClick={() => void copy(commands[client])}>
                            {t("creator.copy")}
                        </button>
                    </div>
                    <ol className="creator-mcp-steps">
                        <li>
                            <span aria-hidden>①</span> <a href={keyLink}>{t(userId ? "creator.apiKeys" : "creator.signInKeys")}</a>
                        </li>
                        <li>
                            <span aria-hidden>②</span> <a href="#creator-mcp-config">{t("creator.mcpPaste")}</a>
                        </li>
                        <li>
                            <span aria-hidden>③</span> <a href="#creator-mcp-capabilities">{t("creator.mcpCapabilities")} →</a>
                        </li>
                    </ol>
                </section>

                <section className="space-y-4" id="creator-mcp-capabilities">
                    <h2>{t("creator.mcpCapabilities")}</h2>
                    <div className="creator-mcp-articles">
                        {toolGroups.map(([label, ...names]) => (
                            <article key={label}>
                                <h3 className="font-semibold">{t(label)}</h3>
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {names.map((name) => (
                                        <code key={name} className="break-all rounded bg-muted px-2 py-1 text-xs">
                                            {name}
                                        </code>
                                    ))}
                                </div>
                            </article>
                        ))}
                    </div>
                    <div className="rounded-xl border border-border bg-surface p-4">
                        <h3 className="font-semibold">{t("creator.mcpDelegate")}</h3>
                        <p className="mt-2 text-muted-foreground">{t("creator.aboutStepAgentBody")}</p>
                        <code className="mt-2 inline-flex flex-wrap gap-2">agent_start → agent_status</code>
                    </div>
                </section>
                <section className="space-y-4">
                    <h2>{t("creator.mcpPrompts")}</h2>
                    <div className="creator-mcp-articles">
                        {examples.map(([label, prompt, tools]) => (
                            <article className="flex flex-col gap-3" key={prompt}>
                                <h3 className="font-semibold">{t(label)}</h3>
                                <blockquote className="flex-1">{t(prompt)}</blockquote>
                                <code className="text-sm text-muted-foreground">{tools}</code>
                                <Button className="self-start" onClick={() => void copy(t(prompt))}>
                                    {t("creator.copy")}
                                </Button>
                            </article>
                        ))}
                    </div>
                </section>
                <section id="creator-mcp-config" className="space-y-3">
                    <h2>{t("creator.mcpConfiguration")}</h2>
                    <p>{t(client === "other" ? "creator.mcpOtherKeySetup" : "creator.keySetup")}</p>
                    {(client === "Claude Code" || client === "Codex") && (
                        <div className="creator-mcp-code-row">
                            <pre tabIndex={0}>
                                <code>{shellKey}</code>
                            </pre>
                            <button type="button" onClick={() => void copy(shellKey)}>
                                {t("creator.copy")}
                            </button>
                        </div>
                    )}
                    <p>{t("creator.mcpVerify")}</p>
                </section>
                <section className="space-y-3">
                    <h2>{t("creator.mcpBilling")}</h2>
                    <p>{t("creator.mcpCostSummary")}</p>
                    <a className="font-medium underline underline-offset-4" href={keyLink}>
                        {t(userId ? "creator.apiKeys" : "creator.signInKeys")}
                    </a>
                </section>
                <section id="creator-api-keys" className="space-y-3">
                    <h2>{t("creator.mcpKeySafety")}</h2>
                    <p>{t("creator.mcpSecretHandling")}</p>
                    {userId ? (
                        <AccessKeys key={userId} userId={userId} />
                    ) : (
                        <Link className="creator-mcp-key-action" to={keyLink}>
                            {t("creator.signInKeys")}
                        </Link>
                    )}
                </section>
                <section className="space-y-3">
                    <h2>{t("creator.aboutFaq")}</h2>
                    <article className="rounded-xl border border-border bg-surface p-5">
                        <h3>{t("creator.mcpCredentials")}</h3>
                        <p>{t("creator.mcpSecretHandling")}</p>
                    </article>
                    <article className="rounded-xl border border-border bg-surface p-5">
                        <h3>{t("creator.mcpBudgetQuestion")}</h3>
                        <p>{t("creator.mcpCostSummary")}</p>
                    </article>
                </section>
            </div>
        </WorkspacePage>
    );
}
