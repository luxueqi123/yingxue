import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Input, InputNumber, Popconfirm, Table, Tag } from "antd";
import { useTranslation } from "react-i18next";
import { UserPlus } from "lucide-react";
import { useNavigate, useOutletContext } from "react-router";
import { PageHeader } from "@/components/layout/workspace-page";
import { AppModal } from "@/components/ui/product/app-modal";
import { teamKeys } from "@/lib/team-query-keys";
import { inviteTeamUser, leaveTeam, listTeamInvitations, listTeamMembers, removeTeamMember, revokeTeamInvitation, searchTeamInviteCandidates, type TeamSummary } from "@/services/api/teams";
import { useUserStore } from "@/stores/use-user-store";
import { getTeamSeats, setTeamMemberBudget, type TeamMember } from "@/services/api/teams";

const invitationLabels = { pending: "等待接受", accepted: "已接受", rejected: "已拒绝", revoked: "已撤回", expired: "已过期" };

export function TeamMembersPane() {
    const { t } = useTranslation();
    const team = useOutletContext<TeamSummary>();
    const userId = useUserStore((state) => state.user?.id) || "";
    const owner = team.role === "owner";
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const { message } = App.useApp();
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [budgetMember, setBudgetMember] = useState<TeamMember | null>(null);
    const [budget, setBudget] = useState<number | null>(null);
    const [unlimited, setUnlimited] = useState(false);
    const [query, setQuery] = useState("");
    useEffect(() => {
        const timer = setTimeout(() => setQuery(search.trim()), 250);
        return () => clearTimeout(timer);
    }, [search]);
    const prefix = teamKeys.space(userId, team.id);
    const seats = useQuery({ queryKey: [...prefix, "seats"], queryFn: ({ signal }) => getTeamSeats(team.id, signal), enabled: owner && !team.parentId });
    const members = useQuery({ queryKey: [...prefix, "members"], queryFn: ({ signal }) => listTeamMembers(team.id, signal) });
    const changeBudget = useMutation({
        mutationFn: ({ memberId, limit }: { memberId: string; limit: number | null }) => setTeamMemberBudget(team.id, memberId, limit),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: [...prefix, "members"] });
            setBudgetMember(null);
        },
        onError: (error) => message.error(error.message),
    });
    const invitations = useQuery({ queryKey: [...prefix, "invitations"], queryFn: ({ signal }) => listTeamInvitations(team.id, signal), enabled: owner });
    const candidates = useQuery({ queryKey: [...prefix, "candidates", query], queryFn: ({ signal }) => searchTeamInviteCandidates(team.id, query, signal), enabled: owner && open && Boolean(query) });
    const action = useMutation({
        mutationFn: async (input: { kind: "invite" | "revoke" | "remove" | "leave"; id?: string }) => {
            if (input.kind === "invite") return inviteTeamUser(team.id, input.id!);
            if (input.kind === "revoke") return revokeTeamInvitation(team.id, input.id!);
            if (input.kind === "remove") return removeTeamMember(team.id, input.id!);
            return leaveTeam(team.id);
        },
        onSuccess: async (_, input) => {
            if (input.kind === "leave") {
                queryClient.removeQueries({ queryKey: prefix });
                navigate("/teams");
            }
            await queryClient.invalidateQueries({ queryKey: teamKeys.all(userId) });
            message.success(input.kind === "invite" ? "邀请已发送" : "操作成功");
        },
        onError: (error) => message.error(error.message),
    });
    return (
        <div className="space-y-5">
            <PageHeader
                title="成员与邀请"
                description="成员共享团队内容，个人账号与个人积分保持独立。"
                actions={
                    owner ? (
                        <Button type="primary" icon={<UserPlus className="size-4" />} onClick={() => setOpen(true)}>
                            邀请成员
                        </Button>
                    ) : (
                        <Popconfirm title="退出当前空间？" description={team.parentId ? "小组会收回你的可用额度，你仍是公司成员。" : "同时退出该公司下的所有小组，各空间分别收回你的可用额度。"} onConfirm={() => action.mutateAsync({ kind: "leave" })}>
                            <Button danger loading={action.isPending}>
                                退出团队
                            </Button>
                        </Popconfirm>
                    )
                }
            />
            {owner && !team.parentId && (
                <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={() => navigate(`/membership?audience=team&teamId=${encodeURIComponent(team.id)}`)}>购买或续订席位</Button>
                    {seats.data && (
                        <span>
                            成员 {seats.data.used} 人 · 已购 {seats.data.capacity} 席
                        </span>
                    )}
                    {seats.isError && <Alert type="error" title={seats.error.message} />}
                </div>
            )}
            {members.isError ? <Alert type="error" title="成员读取失败" description={members.error.message} action={<Button onClick={() => void members.refetch()}>重试</Button>} /> : null}
            <Table
                rowKey="id"
                loading={members.isPending}
                dataSource={members.data}
                pagination={false}
                scroll={{ x: 550 }}
                columns={[
                    {
                        title: "成员",
                        key: "name",
                        render: (_, member) => (
                            <div>
                                <strong>{member.displayName || member.username}</strong>
                                <div className="text-xs text-foreground/60">@{member.username}</div>
                            </div>
                        ),
                    },
                    { title: "角色", dataIndex: "role", render: (role) => <Tag>{role === "owner" ? "所有者" : "成员"}</Tag> },
                    {
                        title: t("creator.memberBudget"),
                        key: "monthlyBudget",
                        render: (_, member) => {
                            const label = member.monthlyBudgetMicrocredits == null ? t("creator.noBudgetLimit") : t("creator.creditAmount", { amount: member.monthlyBudgetMicrocredits / 1_000_000 });
                            return owner ? (
                                <Button
                                    size="small"
                                    onClick={() => {
                                        setUnlimited(member.monthlyBudgetMicrocredits == null);
                                        setBudget(member.monthlyBudgetMicrocredits == null ? null : member.monthlyBudgetMicrocredits / 1_000_000);
                                        setBudgetMember(member);
                                    }}
                                >
                                    {label}
                                </Button>
                            ) : (
                                label
                            );
                        },
                    },
                    {
                        title: "操作",
                        key: "actions",
                        render: (_, member) =>
                            owner && member.role !== "owner" ? (
                                <Popconfirm
                                    title={`移除 ${member.displayName || member.username}？`}
                                    description={team.parentId ? "可用额度退回小组，已有小组素材保留。" : "同时移出该公司下的所有小组，每个空间分别回收该成员的可用额度。"}
                                    onConfirm={() => action.mutateAsync({ kind: "remove", id: member.id })}
                                >
                                    <Button danger size="small" disabled={action.isPending}>
                                        移除
                                    </Button>
                                </Popconfirm>
                            ) : (
                                <span className="text-foreground/40">—</span>
                            ),
                    },
                ]}
            />
            {owner ? (
                <section className="space-y-3">
                    <h2 className="font-semibold">邀请记录</h2>
                    {invitations.isError ? <Alert type="error" title={invitations.error.message} /> : null}
                    <Table
                        rowKey="id"
                        loading={invitations.isPending}
                        dataSource={invitations.data}
                        pagination={{ pageSize: 10 }}
                        scroll={{ x: 550 }}
                        columns={[
                            { title: "被邀请人", dataIndex: "inviteeName" },
                            { title: "状态", dataIndex: "status", render: (status: keyof typeof invitationLabels) => <Tag>{invitationLabels[status]}</Tag> },
                            { title: "有效期", dataIndex: "expiresAt", render: (value: string) => new Date(value).toLocaleString() },
                            {
                                title: "操作",
                                key: "actions",
                                render: (_, invitation) =>
                                    invitation.status === "pending" ? (
                                        <Button size="small" disabled={action.isPending} onClick={() => action.mutate({ kind: "revoke", id: invitation.id })}>
                                            撤回
                                        </Button>
                                    ) : null,
                            },
                        ]}
                    />
                </section>
            ) : null}
            <AppModal
                centered
                title={budgetMember ? `${t("creator.memberBudget")} · ${budgetMember.displayName || budgetMember.username}` : t("creator.memberBudget")}
                open={Boolean(budgetMember)}
                onCancel={() => setBudgetMember(null)}
                okText={t("common.save")}
                confirmLoading={changeBudget.isPending}
                okButtonProps={{ disabled: !unlimited && (budget == null || !Number.isSafeInteger(Math.round(budget * 1_000_000)) || budget < 0) }}
                onOk={() => {
                    if (budgetMember && (unlimited || budget != null)) changeBudget.mutate({ memberId: budgetMember.id, limit: unlimited ? null : Math.round(budget! * 1_000_000) });
                }}
            >
                <div className="flex flex-wrap items-center gap-3">
                    <Checkbox checked={unlimited} onChange={(event) => setUnlimited(event.target.checked)}>
                        {t("creator.noBudgetLimit")}
                    </Checkbox>
                    <InputNumber aria-label={t("creator.memberBudget")} disabled={unlimited} min={0} max={Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000)} precision={6} value={budget} onChange={setBudget} />
                </div>
            </AppModal>
            <AppModal centered title={team.parentId ? "邀请公司成员加入小组" : "邀请平台用户"} open={open} onCancel={() => setOpen(false)} footer={null}>
                <div className="space-y-4">
                    <Input.Search value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("creator.inviteSearch")} aria-label={t("creator.inviteSearch")} />
                    <p className="text-xs text-foreground/60">{team.parentId ? `可邀请已加入「${team.parentName}」的成员。` : "对方接受后才会加入团队。"}同名用户请核对账号。</p>
                    {candidates.isError ? <Alert type="error" title={candidates.error.message} /> : null}
                    {query && candidates.isFetching ? <p role="status">正在搜索…</p> : null}
                    {query && candidates.data?.length === 0 ? <p>未找到可匹配的用户</p> : null}
                    {candidates.data?.map((candidate) => (
                        <div key={candidate.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                            <div>
                                <strong>{candidate.displayName || candidate.username}</strong>
                                <p className="text-xs text-foreground/60">@{candidate.username}</p>
                            </div>
                            <Button size="small" disabled={candidate.status !== "available" || action.isPending} onClick={() => action.mutate({ kind: "invite", id: candidate.id })}>
                                {candidate.status === "member" ? "已加入" : candidate.status === "pending" ? "待接受" : "邀请"}
                            </Button>
                        </div>
                    ))}
                </div>
            </AppModal>
        </div>
    );
}
