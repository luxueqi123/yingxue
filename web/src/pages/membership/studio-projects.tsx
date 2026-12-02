import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Select, Spin } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { clearProjectHomeModel, getProjectHomeModel, setProjectHomeModel } from "@/services/api/membership";
import { listRemoteCanvasProjects } from "@/services/api/user-data";
import { decodeChannelModel, encodeChannelModel, isAiConfigReady, modelOptionLabel, modelOptionsFromChannels, useEffectiveConfig } from "@/stores/use-config-store";

function ProjectBinding({ userId, projectId }: { userId: string; projectId: string }) {
    const { t } = useTranslation();
    const config = useEffectiveConfig();
    const client = useQueryClient();
    const key = ["studio-project-model", userId, projectId];
    const saved = useQuery({ queryKey: key, queryFn: ({ signal }) => getProjectHomeModel(projectId, signal) });
    const channels = config.channels.filter((item) => item.scope !== "system" && item.transport !== "local-runtime" && item.enabled !== false);
    const models = modelOptionsFromChannels(channels).filter((model) => isAiConfigReady(config, model));
    const initial = saved.data?.binding ? encodeChannelModel(saved.data.binding.channelId, saved.data.binding.modelId) : undefined;
    const [choice, setChoice] = useState<string>();
    const binding = decodeChannelModel(choice ?? "");
    const update = useMutation({
        mutationFn: async (clear: boolean) => (clear ? await clearProjectHomeModel(projectId) : await setProjectHomeModel(projectId, { channelId: binding!.channelId, modelId: binding!.model })),
        onSuccess: (result) => {
            client.setQueryData(key, result);
            setChoice(undefined);
        },
    });
    if (saved.isPending) return <Spin />;
    if (saved.isError) return <Alert type="error" title={saved.error.message} action={<Button onClick={() => void saved.refetch()}>{t("common.retry")}</Button>} />;
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Select aria-label={t("creator.projectModel")} placeholder={t("creator.projectModel")} className="min-w-48" value={choice ?? initial} options={models.map((value) => ({ value, label: modelOptionLabel(config, value) }))} onChange={setChoice} />
            <Button disabled={!binding || !choice || !models.includes(choice) || choice === initial} loading={update.isPending} onClick={() => update.mutate(false)}>
                {t("common.save")}
            </Button>
            {initial && (
                <Button disabled={update.isPending} onClick={() => update.mutate(true)}>
                    {t("creator.unbindModel")}
                </Button>
            )}
            <Link to="/settings?section=channels">{t("creator.byok")}</Link>
            {update.isError && <Alert type="error" title={update.error.message} />}
        </div>
    );
}

export default function StudioProjects({ userId }: { userId: string }) {
    const { t } = useTranslation();
    const projects = useQuery({ queryKey: ["studio-project-list", userId], queryFn: () => listRemoteCanvasProjects() });
    const [selected, setSelected] = useState("");
    const options = (projects.data?.projects ?? []).map((project) => ({ label: project.title, value: project.id }));
    const id = options.some((p) => p.value === selected) ? selected : options[0]?.value;
    return (
        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <h2 className="font-semibold">{t("creator.projectModel")}</h2>
            {projects.isPending ? (
                <Spin />
            ) : projects.isError ? (
                <Alert type="error" title={projects.error.message} action={<Button onClick={() => void projects.refetch()}>{t("common.retry")}</Button>} />
            ) : id ? (
                <>
                    <Select aria-label={t("creator.project")} className="min-w-48" value={id} options={options} onChange={setSelected} />
                    <ProjectBinding key={id} projectId={id} userId={userId} />
                    <Link to={"/canvas/" + encodeURIComponent(id)}>{t("creator.openCanvas")}</Link>
                </>
            ) : (
                <Link to="/canvas">{t("creator.openCanvas")}</Link>
            )}
        </section>
    );
}
