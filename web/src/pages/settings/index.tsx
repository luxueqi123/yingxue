import { ComfyUIBridgeSettingsPane } from "./comfyui-bridge-settings-pane";
import { LocalCliSettings } from "./local-cli-settings";
import { workspaceBackTarget } from "@/lib/workspace-navigation";
import { MonitorUp, SquareTerminal } from "lucide-react";
import { App, Button } from "antd";
import { ArrowLeft, Boxes, Bug, Cloud, Inbox, MessageSquareText, RadioTower, ShieldCheck, SlidersHorizontal, UserRound, Workflow, BookMarked } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { UserOSSSettingsForm } from "@/components/layout/user-oss-settings-form";
import { secretKeyProtocolIds, useUserProtocolCatalog } from "@/hooks/use-user-protocol-catalog";
import { refreshSystemChannels } from "@/lib/user-session";
import { useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { ChannelSettingsPane, channelValidationError, focusInvalidChannelField, isChannelReady } from "./channel-settings-pane";
import { ModelDefaultGrid } from "./model-default-grid";
import { PromptPreferencesPane } from "./prompt-preferences-pane";
import DiagnosticsPanel from "./diagnostics-panel";
import AgentMemoryPane from "@/components/settings/agent-memory-pane";
const RunningHubSettingsPane = lazy(() => import("./runninghub-settings-pane").then((module) => ({ default: module.RunningHubSettingsPane })));
import { COMFYUI_PLUGIN_ID, RUNNINGHUB_PLUGIN_ID } from "@/lib/plugins/builtin/workflows";
import { usePluginStore } from "@/stores/use-plugin-store";
import { ProfilePane } from "./profile-pane";
import { FeedbackInboxPane } from "./feedback-inbox-pane";
import { ArkAssetsPane } from "./ark-assets-pane";
import { PreferencesPane } from "./preferences-pane";
import { arkPortraitOverviewQueryKey, getArkPortraitOverview } from "@/services/api/ark-portraits";
import { getUserOSSSetting, type UserOSSSetting } from "@/services/api/resources";
import "./settings-page.css";
type ConfigSectionKey = "local-cli" | "comfyui" | "profile" | "channels" | "models" | "runninghub" | "preferences" | "prompts" | "agent-memory" | "storage" | "ark-assets" | "diagnostics" | "feedbacks";
type ConfigSectionGroup = "general" | "creation" | "integrations" | "support";
const configSectionGroups: ConfigSectionGroup[] = ["general", "creation", "integrations", "support"];
/**
 * 分类按用途分组：账户与通用 → 创作 → 渠道与存储 → 帮助与反馈。
 * 分组名在 settings.groups.<group>，分类名称与说明在 settings.sections.<key>。
 */
const configSections: Array<{ key: ConfigSectionKey; group: ConfigSectionGroup; icon: ReactNode }> = [
    { key: "local-cli", group: "integrations", icon: <SquareTerminal className="size-4" /> },
    { key: "comfyui", group: "integrations", icon: <MonitorUp className="size-4" /> },
    { key: "profile", group: "general", icon: <UserRound className="size-4" /> },
    { key: "preferences", group: "general", icon: <SlidersHorizontal className="size-4" /> },
    { key: "models", group: "creation", icon: <Boxes className="size-4" /> },
    { key: "prompts", group: "creation", icon: <MessageSquareText className="size-4" /> },
    { key: "agent-memory", group: "creation", icon: <BookMarked className="size-4" /> },
    { key: "channels", group: "integrations", icon: <RadioTower className="size-4" /> },
    { key: "runninghub", group: "integrations", icon: <Workflow className="size-4" /> },
    { key: "storage", group: "integrations", icon: <Cloud className="size-4" /> },
    { key: "ark-assets", group: "integrations", icon: <ShieldCheck className="size-4" /> },
    { key: "feedbacks", group: "support", icon: <Inbox className="size-4" /> },
    { key: "diagnostics", group: "support", icon: <Bug className="size-4" /> },
];
export function isConfigSection(value: string | null): value is ConfigSectionKey {
    return configSections.some((section) => section.key === value);
}
export default function SettingsPage({ defaultSection = "profile", standaloneChannels = false, channelHelp }: { defaultSection?: ConfigSectionKey; standaloneChannels?: boolean; channelHelp?: ReactNode } = {}) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const location = useLocation();
    const returnFromSettings = () => {
        const target = workspaceBackTarget(location.state, "/home");
        navigate(target.to, { state: target.state, replace: true });
    };
    const [searchParams, setSearchParams] = useSearchParams();
    const requestedSection = searchParams.get("section") ?? defaultSection;
    const customChannelsEnabled = useUserStore((state) => state.features.customChannelsEnabled);
    const runtimeStatuses = usePluginStore((state) => state.runtimeStatuses);
    const runningHubPluginEnabled = runtimeStatuses[RUNNINGHUB_PLUGIN_ID] === "enabled";
    const comfyUIPluginEnabled = runtimeStatuses[COMFYUI_PLUGIN_ID] === "enabled";
    const pageRef = useRef<HTMLElement>(null);
    const navigationRef = useRef<HTMLElement>(null);
    const config = useConfigStore((state) => state.config);
    const effectiveConfig = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const shouldPromptContinue = searchParams.get("continue") === "1";
    const userId = useUserStore((state) => state.user?.id);
    const userChannels = config.channels.filter((channel) => channel.scope !== "system");
    const protocolCatalog = useUserProtocolCatalog(customChannelsEnabled);
    const secretKeyProtocols = useMemo(() => secretKeyProtocolIds(protocolCatalog), [protocolCatalog]);
    const userOSSQueryKey = ["user-oss-setting", userId] as const;
    const userOSSQuery = useQuery({
        queryKey: userOSSQueryKey,
        queryFn: async ({ signal }) => (await getUserOSSSetting(signal)).setting,
        enabled: Boolean(userId),
        staleTime: 0,
        gcTime: 0,
        refetchOnWindowFocus: true,
        refetchInterval: 30_000,
    });
    const storageSetting = userOSSQuery.data?.allowUserS3 === true ? userOSSQuery.data : undefined;
    const storageVisible = Boolean(storageSetting);
    // 方舟素材库只在管理员开放后显示；读取中或读取失败时，仅在链接直达该分类时保留入口，由分类内展示加载与重试。
    const arkOverviewQuery = useQuery({ queryKey: arkPortraitOverviewQueryKey, queryFn: ({ signal }) => getArkPortraitOverview(signal), enabled: Boolean(userId), staleTime: 60_000 });
    const arkAssetsVisible = arkOverviewQuery.data ? arkOverviewQuery.data.enabled : requestedSection === "ark-assets";
    const visibleConfigSections = useMemo(
        () =>
            (customChannelsEnabled ? configSections : configSections.filter((section) => section.key !== "channels"))
                .filter((section) => section.key !== "runninghub" || runningHubPluginEnabled)
                .filter((section) => section.key !== "ark-assets" || arkAssetsVisible)
                .filter((section) => section.key !== "comfyui" || comfyUIPluginEnabled)
                .filter((section) => section.key !== "storage" || storageVisible),
        [arkAssetsVisible, comfyUIPluginEnabled, customChannelsEnabled, runningHubPluginEnabled, storageVisible],
    );
    const fallbackSection = !customChannelsEnabled && (requestedSection === "channels" || defaultSection === "channels") ? "models" : defaultSection;
    const activeTab = visibleConfigSections.find(({ key }) => key === requestedSection)?.key ?? visibleConfigSections.find(({ key }) => key === fallbackSection)?.key ?? "profile";
    useLayoutEffect(() => {
        pageRef.current?.scrollTo({ top: 0 });
    }, [activeTab]);

    useEffect(() => {
        if (requestedSection !== "storage" || !userOSSQuery.isSuccess || storageVisible) return;
        const next = new URLSearchParams(searchParams);
        next.set("section", "profile");
        setSearchParams(next, { replace: true });
    }, [requestedSection, searchParams, setSearchParams, storageVisible, userOSSQuery.isSuccess]);

    useEffect(() => {
        const navigation = navigationRef.current;
        if (!navigation) return;
        const revealCurrent = () => {
            const current = navigation.querySelector<HTMLElement>("[aria-current=page]");
            if (!current) return;
            const bounds = navigation.getBoundingClientRect();
            const item = current.getBoundingClientRect();
            if (item.left < bounds.left) navigation.scrollLeft += item.left - bounds.left;
            else if (item.right > bounds.right) navigation.scrollLeft += item.right - bounds.right;
            if (item.top < bounds.top) navigation.scrollTop += item.top - bounds.top;
            else if (item.bottom > bounds.bottom) navigation.scrollTop += item.bottom - bounds.bottom;
        };
        revealCurrent();
        const observer = new ResizeObserver(revealCurrent);
        observer.observe(navigation);
        return () => observer.disconnect();
    }, [activeTab, visibleConfigSections]);

    useEffect(() => {
        if (!userId) return;
        let cancelled = false;
        void refreshSystemChannels().catch((error) => {
            if (!cancelled) message.warning(error instanceof Error ? t("account.settings.systemRefreshFailedWith", { error: error.message }) : t("account.settings.systemRefreshFailed"));
        });
        return () => {
            cancelled = true;
        };
    }, [message, t, userId]);
    const selectSection = (section: ConfigSectionKey) => {
        if (!visibleConfigSections.some(({ key }) => key === section)) return;
        const next = new URLSearchParams(searchParams);
        next.set("section", section);
        setSearchParams(next, { replace: true });
    };

    const applySavedStorage = (setting: UserOSSSetting) => {
        const query = { queryKey: userOSSQueryKey, exact: true };
        // 个人配置保存期间，管理员可能已关闭权限。
        queryClient.setQueriesData<UserOSSSetting>(query, (current) => (current?.allowUserS3 === true ? setting : current));
        void queryClient.invalidateQueries(query);
    };

    const finishConfig = () => {
        const invalidChannel = customChannelsEnabled ? userChannels.find((channel) => channelValidationError(channel, secretKeyProtocols)) : undefined;
        if (invalidChannel) {
            selectSection("channels");
            message.warning(t("account.settings.channelError", { name: invalidChannel.name || t("account.settings.channels.unnamed"), error: channelValidationError(invalidChannel, secretKeyProtocols) }));
            focusInvalidChannelField(invalidChannel, secretKeyProtocols);
            return;
        }
        const workflowReady = Boolean(runningHubPluginEnabled && config.runningHub.enabled && config.runningHub.workflowId.trim() && config.runningHub.baseUrl.trim() && config.runningHub.apiKey.trim());
        const localReady = effectiveConfig.channels.some((channel) => channel.transport === "local-runtime" && channel.enabled !== false && Boolean(channel.localModels?.length));
        const comfyReady = comfyUIPluginEnabled && config.comfyBridge.enabled && config.comfyBridge.bridgeId.trim() && config.comfyBridge.workflowId.trim();
        if (!effectiveConfig.channels.some((channel) => isChannelReady(channel, secretKeyProtocols)) && !workflowReady && !localReady && !comfyReady) {
            selectSection(customChannelsEnabled ? "channels" : "models");
            message.error(customChannelsEnabled ? (shouldPromptContinue ? t("account.settings.needChannel") : t("account.settings.noChannel")) : t("account.settings.noSystemModel"));
            return;
        }
        message.success(t("account.settings.saved"));
        returnFromSettings();
    };
    const panes: Record<ConfigSectionKey, ReactNode> = {
        "local-cli": (
            <SettingsPane>
                <LocalCliSettings />
            </SettingsPane>
        ),
        comfyui: (
            <SettingsPane>
                <ComfyUIBridgeSettingsPane />
            </SettingsPane>
        ),
        profile: (
            <SettingsPane>
                <ProfilePane key={userId} />
            </SettingsPane>
        ),
        channels: (
            <SettingsPane>
                <ChannelSettingsPane
                    standalone={standaloneChannels}
                    onOpenModels={() => selectSection("models")}
                    onOpenRunningHub={runningHubPluginEnabled ? () => selectSection("runninghub") : undefined}
                    onOpenComfyUI={comfyUIPluginEnabled ? () => selectSection("comfyui") : undefined}
                />
                {channelHelp}
            </SettingsPane>
        ),
        models: (
            <SettingsPane>
                <div className="settings-pane-header">
                    <div className="min-w-0">
                        <h2>{t("settings.sections.models.label")}</h2>
                        <p>{t("account.settings.modelsDescription")}</p>
                    </div>
                </div>
                <div className="settings-section">
                    <ModelDefaultGrid config={effectiveConfig} onChange={(key, model) => updateConfig(key, model)} />
                </div>
            </SettingsPane>
        ),
        runninghub: runningHubPluginEnabled ? (
            <SettingsPane>
                <Suspense fallback={<span role="status">正在加载工作流配置…</span>}>
                    <RunningHubSettingsPane />
                </Suspense>
            </SettingsPane>
        ) : null,
        preferences: (
            <SettingsPane>
                <PreferencesPane />
            </SettingsPane>
        ),
        prompts: (
            <SettingsPane fill>
                <PromptPreferencesPane />
            </SettingsPane>
        ),
        "agent-memory": (
            <SettingsPane>
                <div className="settings-pane-header">
                    <div className="min-w-0">
                        <h2>{t("settings.sections.agent-memory.label")}</h2>
                        <p>{t("account.settings.agentMemoryDescription")}</p>
                    </div>
                </div>
                <div className="settings-section">
                    <AgentMemoryPane />
                </div>
            </SettingsPane>
        ),
        diagnostics: (
            <SettingsPane>
                <DiagnosticsPanel taskId={searchParams.get("taskId") || undefined} projectId={searchParams.get("projectId") || undefined} />
            </SettingsPane>
        ),
        storage: storageSetting ? (
            <SettingsPane>
                <div className="settings-section">
                    <UserOSSSettingsForm key={userId} setting={storageSetting} onSaved={applySavedStorage} />
                </div>
            </SettingsPane>
        ) : null,
        "ark-assets": (
            <SettingsPane>
                <ArkAssetsPane />
            </SettingsPane>
        ),
        feedbacks: (
            <SettingsPane>
                <FeedbackInboxPane />
            </SettingsPane>
        ),
    };
    if (standaloneChannels && !shouldPromptContinue) {
        const channelSection = ["models", "runninghub", "comfyui"].includes(activeTab) ? activeTab : "channels";
        return (
            <main className="settings-page creator-byok-page app-workspace-page app-user-workspace app-workspace-scroll h-full min-h-0 overflow-y-auto text-foreground">
                <div className="creator-byok-shell">
                    {channelSection !== "channels" && (
                        <button type="button" className="creator-byok-back" onClick={() => selectSection("channels")}>
                            <ArrowLeft size={14} aria-hidden /> {t("creator.byok")}
                        </button>
                    )}
                    {panes[channelSection]}
                </div>
            </main>
        );
    }
    return (
        <main ref={pageRef} className="settings-page app-workspace-page app-user-workspace app-workspace-scroll flex h-full min-h-0 flex-col overflow-y-auto overscroll-y-contain text-foreground">
            {shouldPromptContinue ? (
                <div className="settings-topbar shrink-0">
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                        <Button icon={<ArrowLeft className="size-4" />} onClick={returnFromSettings}>
                            {t("settings.back")}
                        </Button>
                        <Button type="primary" onClick={finishConfig}>
                            {t("settings.saveAndBack")}
                        </Button>
                    </div>
                </div>
            ) : null}
            <div className="settings-library-frame flex min-h-0 flex-1 flex-col md:flex-row">
                <aside className="settings-nav-panel min-h-0 w-full shrink-0 md:w-[200px]">
                    <nav ref={navigationRef} className="thin-scrollbar flex gap-1 overflow-x-auto overscroll-contain p-2 md:block md:h-full md:overflow-x-hidden md:overflow-y-auto" aria-label={t("settings.nav")}>
                        {configSectionGroups.map((group) => {
                            const items = visibleConfigSections.filter((section) => section.group === group);
                            if (!items.length) return null;
                            return (
                                <div key={group} className="settings-nav-group contents md:block md:space-y-1" role="group" aria-labelledby={`settings-nav-group-${group}`}>
                                    <p id={`settings-nav-group-${group}`} className="settings-nav-group-label hidden md:block">
                                        {t(`settings.groups.${group}`)}
                                    </p>
                                    {items.map((item) => {
                                        const selected = item.key === activeTab;
                                        return (
                                            <button
                                                key={item.key}
                                                type="button"
                                                className={`settings-nav-item flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-auto md:w-full md:items-start md:gap-3 md:py-2 ${selected ? "is-active" : "text-foreground/58 hover:bg-muted/55 hover:text-foreground"}`}
                                                onClick={() => selectSection(item.key)}
                                                aria-current={selected ? "page" : undefined}
                                            >
                                                <span className={`shrink-0 md:mt-0.5 ${selected ? "text-[var(--workspace-accent)]" : ""}`}>{item.icon}</span>
                                                <span className="min-w-0">
                                                    <span className="block whitespace-nowrap text-sm font-medium md:whitespace-normal">
                                                        {item.key === "comfyui" ? "ComfyUI Bridge" : item.key === "local-cli" ? t("localTools") : t(`settings.sections.${item.key}.label`)}
                                                    </span>
                                                    <span className="mt-1 hidden text-[var(--fs-label)] leading-4 text-current opacity-65 md:block">
                                                        {item.key === "comfyui" ? t("settingsUi.bridgeWorkflow") : item.key === "local-cli" ? t("settingsUi.runtimeLink") : t(`settings.sections.${item.key}.description`)}
                                                    </span>
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </nav>
                </aside>
                <section className="settings-content flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="settings-content-body flex-1 px-4 py-4 md:px-6 md:py-5">
                        <div className={`settings-pane-root ${activeTab === "prompts" ? "h-full w-full" : "mx-auto w-full max-w-none"}`}>{panes[activeTab]}</div>
                    </div>
                </section>
            </div>
        </main>
    );
}
function SettingsPane({ children, fill = false }: { children: ReactNode; fill?: boolean }) {
    return <div className={fill ? "settings-pane h-full" : "settings-pane"}>{children}</div>;
}
