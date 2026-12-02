import { useQuery } from "@tanstack/react-query";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { modelCompatibilityError, type ModelRequirements } from "@/lib/model-selection";
import { getProjectHomeModel } from "@/services/api/membership";
import { configuredModelMatchesCapability, encodeChannelModel, isAiConfigReady, modelOptionLabel, type AiConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";

export function StudioModelChoice({ projectId, config, requirements, onSelect }: { projectId: string; config: AiConfig; requirements: ModelRequirements; onSelect: (model: string) => void }) {
    const { t } = useTranslation();
    const userId = useUserStore((state) => state.user?.id);
    const enabled = useUserStore((state) => state.features.customChannelsEnabled);
    const saved = useQuery({ queryKey: ["studio-project-model", userId, projectId], queryFn: ({ signal }) => getProjectHomeModel(projectId, signal), enabled: Boolean(userId && enabled && projectId), retry: false });
    const binding = saved.data?.binding;
    if (!binding) return null;
    const channel = config.channels.find((item) => item.id === binding.channelId && item.scope !== "system" && item.transport !== "local-runtime" && item.enabled !== false);
    const model = encodeChannelModel(binding.channelId, binding.modelId);
    if (!channel?.models.includes(binding.modelId) || !isAiConfigReady(config, model) || !configuredModelMatchesCapability(config, model, requirements.capability) || modelCompatibilityError(config, model, requirements)) return null;
    return (
        <Button size="small" aria-pressed={model === config.model} title={modelOptionLabel(config, model)} onClick={() => onSelect(model)}>
            {t("creator.projectModel")}
        </Button>
    );
}
