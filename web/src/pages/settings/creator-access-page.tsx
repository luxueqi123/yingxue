import { useQuery } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Input, InputNumber, Popconfirm, Select } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { useUserStore } from "@/stores/use-user-store";
import { createCreatorKey, listCreatorKeys, revokeCreatorKey, updateCreatorKey, type CreatorKeyPermissions, type CreatorKey } from "@/services/api/creator-access";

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
    const { t } = useTranslation();
    const userId = useUserStore((s) => s.user?.id);
    const byok = useUserStore((s) => s.features.customChannelsEnabled);
    const [client, setClient] = useState("Codex");
    const { message } = App.useApp();
    const endpoint = window.location.origin + "/api/mcp";
    const commands: Record<string, string> = {
        Codex: `codex mcp add yingxue --url ${endpoint} --bearer-token-env-var YINGXUE_API_KEY`,
        "Claude Code": `claude mcp add --transport http yingxue ${endpoint} --header "Authorization: Bearer $YINGXUE_API_KEY"`,
        "Claude Code (PowerShell)": `claude mcp add --transport http yingxue ${endpoint} --header "Authorization: Bearer $env:YINGXUE_API_KEY"`,
        Cursor: JSON.stringify({ mcpServers: { yingxue: { url: endpoint, headers: { Authorization: "Bearer ${env:YINGXUE_API_KEY}" } } } }, null, 2),
    };
    return (
        <WorkspacePage>
            <div className="mx-auto max-w-4xl space-y-6 pb-8">
                <PageHeader title="MCP / API" actions={byok && <Link to="/settings?section=channels">{t("creator.byok")}</Link>} />
                <section className="space-y-3">
                    <Select aria-label="MCP client" value={client} onChange={setClient} options={Object.keys(commands).map((value) => ({ value, label: value }))} />
                    <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-border bg-surface p-4">{commands[client]}</pre>
                    <Button
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(commands[client]);
                                message.success(t("creator.copied"));
                            } catch (error) {
                                message.error((error as Error).message);
                            }
                        }}
                    >
                        {t("creator.copy")}
                    </Button>
                    <p>{t("creator.keySetup")}</p>
                </section>
                {userId ? (
                    <AccessKeys key={userId} userId={userId} />
                ) : (
                    <Link to="/login?next=%2Fmcp">
                        <Button type="primary">{t("creator.signInKeys")}</Button>
                    </Link>
                )}
            </div>
        </WorkspacePage>
    );
}
