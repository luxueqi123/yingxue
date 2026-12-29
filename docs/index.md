# 映雪 · AI 文档索引

面向 AI 的短索引。详细文档维护规则见 [AGENTS.md](../AGENTS.md) 第 10 节「文档同步」。

本索引用于**防止不同 AI 模型与协作者在接手时因文档杂乱而失真**。查阅时严格按 **Tier 0 → Tier 1 → Tier 2 → Tier 3** 优先级采信，低层级文档绝不能覆盖高层级事实。

---

## Tier 0：终极真相（代码与自动化守卫）

- 实际代码与配置（`backend/`、`web/`、`yingce-agent/`、`docker-compose*.yml`）
- 后端分层静态守卫：`backend/internal/architecture_test.go`（`TestArchitectureLayering`）
- 推送前统一验证脚本：`scripts/verify-before-push.mjs`

---

## Tier 1：唯一权威规范（SSOT，接手必读）

| 文档 | 职责 |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | AI 协作总纲、红线、部署边界与工作流入口 |
| [系统架构与分层规范](content/docs/backend/architecture.mdx) | 全栈拓扑、前后端分层铁律、核心横切契约与演进边界 |
| [工程与代码规范](content/docs/backend/coding-standards.mdx) | Go / TypeScript / SQL / 安全 / 测试规范、术语表与 AI 反模式清单 |
| [UI 设计系统规范](ui-design-system.md) | 视觉原则、三层 Token、动效与空态交互合同 |

---

## Tier 2：现行专题与事实文档（按需查阅）

### 后端与基础设施
- [本地开发](content/docs/backend/local-development.mdx)：宿主机启动、Compose 公网地址、SMTP 日志与本地转写
- [Agent 本地开发](AGENT_LOCAL_DEVELOPMENT.md)：Pi Agent 嵌入模式与独立 `yingce-agent` 联调
- [HTTP API 合同](content/docs/backend/http-api.mdx)：接口清单、信封格式、错误码与 SSE 约定
- [后端数据库](content/docs/backend/backend-database.mdx)：数据表结构、字段约束与迁移链
- [代码功能地图](content/docs/backend/code-map.mdx)：按业务模块快速定位前后端入口
- [协议插件与声明式适配](content/docs/backend/protocol-plugins.mdx) · [请求协议](content/docs/backend/request-protocols.mdx) · [官方视频协议](content/docs/backend/official-video-protocols.mdx)
- [渠道、模板与批量配置](content/docs/backend/channel-configuration.mdx) · [视频 Token 计费](content/docs/backend/video-token-billing.mdx) · [图片用量计费](content/docs/backend/image-usage-billing.mdx)
- [画布数据结构](content/docs/backend/canvas-data-structure.mdx) · [画布操作同步](content/docs/backend/canvas-operations-sync.mdx) · [任务稳定性](content/docs/backend/task-runtime-stability.mdx)
- [Agent MCP](content/docs/backend/agent-mcp.mdx) · [Agent Prompt 策略](content/docs/backend/agent-prompt-policy.mdx) · [画布 Agent 外观](content/docs/backend/canvas-agent-appearance.mdx)
- [电商 Agent 与知识库](content/docs/backend/ecommerce-agent.mdx) · [微信登录](content/docs/backend/wechat-login.mdx) · [技能策展](content/docs/backend/skill-curation.mdx)
- [AI 审美批改画布插件](content/docs/plugins/ai-art-critique.mdx) · [插件系统](content/docs/plugins/plugin-system.mdx) · [支付插件运行时](content/docs/plugins/payment-plugin-runtime.mdx)

### 部署、总览与进度
- [Docker 部署](content/docs/overview/docker.mdx)：默认服务器官方 Release + `docker-compose.deploy.yml` + Host Updater 方案
- [在线更新与安全回退](content/docs/backend/system-update.mdx)：受管部署条件、备份、迁移与回退
- [功能清单](content/docs/overview/features.mdx) · [工作台](content/docs/overview/workbench.mdx) · [快速开始](content/docs/overview/quick-start.mdx) · [本地连接与 CLI / Agent 接入](content/docs/overview/bridge-cli.mdx)
- [待办](content/docs/progress/todo.mdx) · [待测试](content/docs/progress/pending-test.mdx)（长日志按需检索，不整篇载入上下文）

---

## Tier 3：专项设计沉淀与架构决策（`docs/design/`、`docs/adr/`、`docs/plans/`）

> 以下文档记录特定子系统的设计合同或演进计划；引用前须核对当前代码实现，不得覆盖 Tier 0/1/2。

### 专项设计合同（`docs/design/`）
- [管理后台 UI 与布局规范](design/admin-ui-design-standard.md) · [管理后台 PC 视觉回归基线](design/admin-ui-visual-regression-baseline.md)
- [团队空间、积分划拨与素材共享](design/team-workspace-design.md)
- [资源访问与 OSS/CDN 分发架构重构](design/resource-delivery-architecture.md)
- [画布批量生成一致性治理](design/canvas-consistency-repair.mdx) · [画布节点可读性](design/canvas-node-visual-contrast.mdx) · [画布浮动控件](design/canvas-floating-controls.mdx)
- [站点及外观与皮肤主题设计合同](design/site-appearance-and-skins.mdx) · [UI 皮肤库架构设计](design/ui-skin-library.mdx) · [工作区外壳设计沉淀](design/workspace-shell-design.mdx)
- [用户诊断包设计](design/user-diagnostic-bundle.mdx) · [yingce-bridge 多设备本地执行架构](design/yingce-bridge-architecture.md)

### 现行架构决策（`docs/adr/`）与自研组件计划（`docs/plans/`）
- [ADR-0008：自研 UI 组件层与 AntD 替换](adr/0008-ui-component-layer-antd-replacement.md)（实施计划见 [ui-kit-rollout-plan.mdx](plans/ui-kit-rollout-plan.mdx)，组件规范见 [ui-design-system.mdx](plans/ui-design-system.mdx)）
- [ADR-0009：媒体产出模型与选用模型分开记录](adr/0009-produced-model-separate-from-selection.md)
- [ADR-0055：图片参数合同](adr/0055-image-parameter-contract.md)

- [影策品牌首页](design/story-creation-homepage.md)：六幕电影卷轴、公开入口、故事素材、工作台预览与响应式降级。

- [插件平台与市场演进调研](design/plugin-platform-and-marketplace-research.md)：插件机制代码审计、对外回应、外部 SDK 与隔离运行时、独立插件验收、受控目录到公开市场的分阶段方案（调研建议，未实施）。

- [站点及外观与皮肤主题设计合同](design/site-appearance-and-skins.mdx)：品牌一致性、登录页与邮件、SEO/备案、三层皮肤令牌、无闪屏启动顺序和验收边界。

- [工作区外壳设计沉淀](design/workspace-shell-design.mdx)：侧栏（260px 可折叠导航 + 分组折叠）、主区卡片、顶部栏（账户/公告/主题）的设计决策与样式约束。

- [画布节点可读性设计沉淀](design/canvas-node-visual-contrast.mdx)：节点外壳、空态和图片创作面板在浅色/深色画布上的表面、边界、阴影与控件状态约束。

- [画布浮动控件设计沉淀](design/canvas-floating-controls.mdx)：顶部操作区、底部 Dock、小地图和右下角工作模式切换的浮动面板、定位与响应式约束。

- [用户诊断包设计](design/user-diagnostic-bundle.mdx)：面向普通用户的一键日志导出、前后端链路关联、脱敏、权限与排障方案。

- [生产静态发布与缓存](content/docs/backend/local-development.mdx#生产静态发布与缓存)：Vite 哈希分包、Nginx 缓存、旧标签页兼容、数据盘发布与回滚门禁。

- [肖像权可识别性排查画布插件实施规格](design/portrait-clearance-canvas-plugin.mdx)：TypeScript 重写、画布节点与全屏工作台、项目模型复用、本机 ONNX/百度识图/候选去重、任务合同、报告和验收方案。

- [AI 审美批改画布插件方案](design/ai-art-critique-solution.md)：云端视觉分析、并行 Reviewer、问题定位、AI 修改提示词与前端 SVG 标注的职责边界和交互设计。

- [LLM、Image、Video 主流请求协议全景与影策兼容性调查](design/model-request-protocol-landscape.md)：主流原生协议、聚合网关、图片/视频异步任务、参考素材 role、当前插件映射缺口与 MiniMax H3 专项审计。

- **历史归档，停止实施**：[编辑器预设插件化实施规格](plans/editor-preset-plugin-implementation.md)：参考 open-vetta 万物皆可插件，把编辑器做成预设插件的分阶段实施计划（SDK v2、命令状态机、8 个 editor 预设插件（含 AI 助手）、后端转写/导出任务、权限执行校验、AI 对话式剪辑），含产品视图、接口草案与文件规划。
- **历史归档，停止实施**：[编辑器实施 Runbook](plans/editor-implementation-runbook.md)：分步执行计划——M0~M6 里程碑 + 原子步明细（每步改动文件/验证/完成标准）、依赖关系、验证命令速查、高风险步与回退。解决「一次性实施效果差」：每步可验证、可回退、看得见进度。

## 决策记录（`docs/adr/`）

ADR-0001～0007 的站内手工剪辑方案已随产品减负退场，保留为历史决策；不再据此新增剪辑能力。短剧自动合成和外部交付仍由当前业务实现负责。

- [ADR-0001：编辑器整合边界](adr/0001-editor-integration-boundary.md)：借鉴 Concat 架构形态但以 TS 时间线状态机为真相源，不移植 Rust 引擎；媒体重活放 Go 后端。
- [ADR-0002：编辑命令协议](adr/0002-edit-command-protocol.md)：时间线唯一修改入口为可序列化编辑命令，手势 echo、有界快照撤销、防抖保存。
- [ADR-0003：预览与导出分层](adr/0003-preview-export-layering.md)：交互近似预览 + 单一滤镜图计划驱动导出，禁止手写第二套滤镜串。
- [ADR-0004：自动字幕转写服务化](adr/0004-autocaption-transcription-service.md)：转写为 Go 后端异步任务，结果写回字幕轨道。
- [ADR-0005：编辑器预设插件架构](adr/0005-editor-preset-plugin-architecture.md)：参考 open-vetta「万物皆可插件」，编辑器全部 UI 与能力为预设插件贡献，插件 SDK 演进为 v2（UI 插槽 + 预设分发 + 权限执行校验）。
- [ADR-0006：语音滤镜与项目模板](adr/0006-voice-filters-and-templates.md)：补充评估 Concat 剩余两个缺口——语音滤镜走 Web Audio 预览近似 + ffmpeg 音频滤镜图导出，模板走项目快照服务化；均为预设插件且服从单一滤镜图计划。
- [ADR-0007：AI 编辑交互](adr/0007-ai-editing-interaction.md)：对话式剪辑作为预设插件——AI 输出受约束命令 JSON（schema 校验 fail-closed），与手势命令同队列同撤销栈；≤3 条直接执行、批量改动 diff 预览待确认。
 - [ADR-0008：自研 UI 组件层与 AntD 替换](adr/0008-ui-component-layer-antd-replacement.md)：`components/ui` 重建为自研组件层（Celadon UI），吸收 dbx 契约形态（族目录+barrel）与 BoardUI 设计深度（语义状态矩阵/复合排版/RAC 原语/动效纪律/agentic 产品块），分阶段替换 AntD（依赖面 180 文件/41 导入）最终脱离；试点画布工具条/节点徽章，唯一实施计划见 [plans/ui-kit-rollout-plan.mdx](plans/ui-kit-rollout-plan.mdx)，活规范见 [plans/ui-design-system.mdx](plans/ui-design-system.mdx)。
- [ADR-0009：媒体产出模型与选用模型分开记录](adr/0009-produced-model-separate-from-selection.md)：生成成功时冻结产出模型，选用模型继续随下拉变化；角标按当前目录解析展示名。

## 按约定维护的文档（`docs/content/docs/`）

功能、代码地图和待验证边界维护在以下页面：

- [AI 审美批改画布插件](content/docs/plugins/ai-art-critique.mdx)
- [功能](content/docs/overview/features.mdx)
- [本地开发](content/docs/backend/local-development.mdx)
- [HTTP API 合同](content/docs/backend/http-api.mdx)
- [相对深度视频](content/docs/backend/video-depth.mdx)
- [后端数据库](content/docs/backend/backend-database.mdx)
- [代码地图](content/docs/backend/code-map.mdx)
- [待测试](content/docs/progress/pending-test.mdx)

## 近期整合记录

- [LTV Midjourney 原参数与输出合同核查](design/ltv-midjourney-integration.mdx)：64 个案例／1,760 个节点的四输出、参数命令、版本与第三方网关差异；尚未接通或放行。

- [LTV 精选 200 案例执行与验收](content/docs/progress/featured-200-integration.mdx)：原站顺序、顺序替补、工程快照和逐项上线口径。

- [v1.2.9 映雪整合发布](content/docs/overview/yingxue-v129-release.mdx)：生产发布、迁移、验证及回退边界。
- [最新上游与非案例创作资产融合](content/docs/progress/upstream-assets-20260924.mdx)：本地实现范围与发布状态。
- [二开接入全线重审](content/docs/progress/integration-reassessment-20260925.mdx)：原生技术合同、修正项和待验证边界。
- [案例品牌标识核查](content/docs/progress/case-brand-review-20260924.md)：撤下策略、已发布批次和仍在进行的审查。
- [上游 main 同步记录](content/docs/progress/upstream-main-sync-20260922.md)
