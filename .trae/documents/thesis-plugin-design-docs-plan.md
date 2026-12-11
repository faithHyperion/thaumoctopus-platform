# 论文插件（plugin-thesis）设计与任务文档 —— 编写计划

## Context

插件仓库 `d:\zzz\thaumoctopus\thaumoctopus-plugins` 已重建基础框架（types-only SDK、类型镜像、manifest/build/pack 校验、26 项工具链测试），但没有任何业务插件。旧论文插件实现只存在于 git 历史（`b54361d^:packages/plugin-thesis`），且已被确认为半成品：无真实 LLM 调用、16 个 Remote 方法逐次传绝对路径、三套互不兼容的 TipTap 解析器、导出不读格式配置、`onBlur` 单点保存且无 revision、确认后整项目锁死、每次读取全量扫描 workspace。

用户已拍板四项决策：

1. MVP = 写作主链路（项目/大纲/章节编辑/自动保存/会话协作/格式检查/docx 导出），文献与引用推到 v2。
2. 章节正文以 **Markdown 文件** 为真源。
3. 客户端形态 = **workbench tile + 全屏工作台**。
4. 存储 = 首次进入时用户手动指定一个「论文工作目录」，所有项目与资料都在该目录内。

本计划的任务是：在插件仓库中产出一套自包含文档，交给其他 coding agent 分阶段实现，不需要本人写业务代码。

## 已核实的平台事实（文档必须按此写，避免其他 agent 走旧 SDK 老路）

- `packages/plugin-sdk` 只导出类型；旧实现里的 `TypertRemoteService` / `Remote` / `PluginRemoteError` / `registerResourceProvider` / `retainSessionResource` / `defineTool` 等运行时值**已不存在**。
- Host 运行时值必须来自平台 peer 包：`@deepseek-ai/dsh-typert-protocol`（`TypertRemoteService`、`Remote`、`RemoteError`、`bindTypertRemote`）、`@deepseek-ai/dsh-tools`（`defineTool`）、`@deepseek-ai/dsh-home-paths`（解析 dsh home）。Host 打包已把 `@deepseek-ai/*` 设为 external，且 `validate-tarball.mjs` 要求这些 specifier 出现在 `peerDependencies`。
- Remote 声明方式：`class X extends TypertRemoteService { constructor(ctx) { super(ctx, '<serviceKey>', { namespace: '<ns>' }) } @Remote('method') ... }`；失败用 `RemoteError` + `declare module ... RemoteErrorDetailsMap` 合并 code（`<domain>/<reason>`）。参考平台 `docs/cookbook/adding-a-remote-api.md`。
- Typert 生成：`plugin.config.mjs` 必须导出 `GENERATE_TYPERT = true`；`tooling/scripts/build.mjs` 会生成并校验 `lib/typert.host.js`、`lib/typert.remote-client.js`；manifest 需要 `./typert`、`./remote` 两个导出。
- Client 只允许 11 个 baseline 运行时模块（react、react-dom、cordis、zod、tanstack-virtual、dsh-client-store、ui-slots、ui-primitives、dockkit 等）；其余运行时 import 需 `dsh.client.external` 并在 build 的 `PLATFORM_MODULES` 中扩展。**新设计要主动避免非 baseline 运行时 import**：`SessionProvider`、`renderFactorySlot`、`useResource` 都是渲染器给的 props，`ctx.sessions` / `ctx.remote` / `ctx.locale` / `ctx.slots` 是注入服务，均为类型引用即可。
- workbench 契约（`packages/thaumoctopus/workbench/src/client/contract/slots.ts`）：`workbench.tile`（list/root，注册需 `id`/`order`/`label` thunk）与 `workbench.tile.body`（keyed/session-maybe，`key` 与 tile id 相同，owner 提供 `onClose`）。
- 内嵌会话：`conversation.content` 是 Factory，`variant: 'embedded' | 'main'`、`phase`、`hero`、`onWorkspaceSelected`；配合 `SessionProvider session={reference}` + 自身声明的 `scope: 'session'` 子 slot。保留会话用 `ctx.sessions.retain(id, { source, facets: { conversation: true }, signal })`（见 `packages/experimental/client-ui-sidechat/src/client/resource.ts` 与 `views.tsx`），并 `declare module` 合并 `SessionReferenceSourceMap` / `ResourceProtocolMap`。
- 工具：`export const inject = ['tools']`，`ctx.tools.register(defineTool({...}))`；`output.schema` + `output.render`；参数字面量走 `ParameterSchemaSpec`。
- 会话创建/预设：旧实现用 `ctx.sessions.create({ agentPreset: 'thesis', ... })`，预设由 `cordis.patch.yml` 的 `@deepseek-ai/dsh-agent-preset` 行声明（id/name/description/order/plugins: persona + tool-thesis）。
- 目录选择：`ctx.remote.directoryPicker.pick(signal)`，client `inject` 需含 `remote.directoryPicker`。

## 交付物（全部位于插件仓库，不改平台仓库）

目录：`d:\zzz\thaumoctopus\thaumoctopus-plugins\docs\thesis\`

### 1. `README.md` — 索引与决策摘要

- 一页纸说明：目标、MVP 范围、非目标（文献库/引用/多人协作/PDF 阅读）、四项已定决策、文档阅读顺序。
- 与插件仓库根 README / AGENTS.md 的关系说明。

### 2. `01-design.md` — 产品与架构设计

- **用户旅程**：首次进入 → 选择论文工作目录 → 项目列表 → 新建项目 → 三栏工作台（大纲 / Markdown 编辑器 / 会话）。
- **目录结构**（磁盘即真相）：
  ```
  <thesisHome>/
    projects/<项目文件夹>/
      project.json          # schemaVersion、id、title、degree、discipline、status、sections 树、sessions、chatSplit、时间戳
      sections/<sectionId>.md   # 仅正文 Markdown，无 front matter
      assets/               # v2 预留，MVP 不写
      exports/              # 导出产物
  ```
  明确：项目身份只认 `project.json.id`；文件夹名可改、不参与解析；元数据只在 project.json，正文只在 .md，避免双写漂移。
- **章节模型**：扁平 `sections[]` + `parentId` + `order`，标题级别由树深度决定；`status: draft | confirmed`；`revision` 单调节号用于并发保护。项目状态由章节状态派生，不单独置 final。
- **保存模型**：编辑器 800ms 防抖自动保存 + 失焦保存；`writeSection` 带 `expectedRevision`（可选），不匹配返回 `thesis/conflict` 并回带最新 revision，UI 提示「文件已被其他方修改」并提供重载；Agent 工具写入走同一服务，禁止绕过 revision。
- **导出管线（单一真相）**：Markdown → 统一 token/AST（`marked` 或等价）→ ①预览 HTML ②docx 渲染器；两者共用同一棵树，不允许第三套解析器。格式配置 `resolveFormat` 输出唯一的 `ResolvedFormat`，字体/字号/边距/标题级别全部由它驱动。
- **Host / Client 边界**：Host 只做存储、领域规则、导出、格式检查；Client 只做状态编排与渲染。列出每个文件职责。
- **不做什么**：不做文件监听（v1 不热更新外部编辑）、不做图片插入、不做引用管理、不做多用户。

### 3. `02-contracts.md` — 数据与接口契约（可直接抄写实现）

- `project.json` 完整 TypeScript 类型 + JSON 示例 + schemaVersion 迁移策略（读到未知版本拒绝并提示，不静默降级）。
- 所有 Remote 方法的精确签名（参数、返回、错误码）：`workspace.read/save`、`projects.list/create/remove`、`project.read`、`section.read/write/create/move/remove/confirm/reopen`、`project.setChatSplit`、`project.attachSession/detachSession`、`format.check`、`export.docx`。每个方法标注 `signal` 是否为最后参数。
- `RemoteErrorDetailsMap` 合并的全部 code：`thesis/no-workspace`、`thesis/not-found`、`thesis/conflict`、`thesis/confirmed`、`thesis/invalid-input`、`thesis/io`、`thesis/unsupported-version`，及各自 details 字段。
- 模型工具契约：`thesis_list_projects`、`thesis_read_project`、`thesis_read_section`、`thesis_write_section`、`thesis_create_section` 的参数 schema、返回 canonical JSON、失败语义；特别写明「写入已 confirm 章节必须失败」「content 必须是 Markdown 全文，不做富文本转换」。
- Client slot 契约：`workbench.tile` / `workbench.tile.body` 注册参数；`thesis.conversation`（single/session）；`conversation.content` Factory 调用参数；`SessionReferenceSourceMap` 与 `ResourceProtocolMap` 的 merge 声明；locale 命名空间键集要求（zh 为真源、en 用 `satisfies` 校验）。
- 构建与清单契约：`package.json` 的 `exports`/`files`/`peerDependencies`/`dsh` 字段完整示例；`plugin.config.mjs` 的 `GENERATE_TYPERT`；`cordis.patch.yml` 的插入行与 thesis 预设配置。

### 4. `03-tasks.md` — 分阶段任务清单（给其他 agent 执行）

按可独立验收的里程碑拆分，每个任务包含：目标、涉及文件、依赖、验收标准、必须新增的测试、验证命令（`pnpm --filter ... build` / `pnpm test` / `pnpm run verify:types` / `pack` + `validate:tarball`）。建议拆分：

1. **T0 契约骨架**：`packages/plugin-thesis` 目录、manifest、tsconfig、`plugin.config.mjs`、空 host/client 入口、`cordis.patch.yml`；跑通 build + pack + validate-tarball（无业务逻辑）。
2. **T1 领域层（纯函数）**：`domain/text.ts`（字数、纯文本）、`domain/format.ts`（GB/T 7713 默认值 + `resolveFormat` + `checkDocument`）、`domain/tree.ts`（章节树校验/移动/深度→标题级别）、`domain/state.ts`（draft/confirmed 与项目状态派生）。全部单测，不碰 IO。
3. **T2 存储层**：project.json 读写（原子写 tmp+rename）、section .md 读写、revision、schemaVersion、路径安全（禁止逃逸 thesisHome）、损坏项目隔离、`projects.list` 只扫 `projects/*/project.json`；含并发写与 Windows 路径测试。
4. **T3 Remote 服务**：`ThesisService extends TypertRemoteService`，实现 `02-contracts.md` 全部方法；`node:test`/vitest 直接对 service 方法测试（不起 HTTP）；确认 Typert 生成产物存在且 client 可 `$mount`。
5. **T4 模型工具**：三个只读 + 两个写入工具，`defineTool` + `output.render`；测试写明写 confirmed 章节、revision 冲突、非法 workspace 的失败路径；与 T3 共用服务，不重复实现规则。
6. **T5 导出**：Markdown → 统一 AST → docx；字体/字号/边距/标题级别全部读 `ResolvedFormat`；单测覆盖标题层级、列表、引用、粗斜体、代码块；与预览共用 AST 的快照测试。
7. **T6 Client 骨架**：apply 中 `$mount` remote、`ctx.locale.register`、`ctx.slots.inject('workbench.tile'/'workbench.tile.body')`；首次进入的工作目录门禁（`directoryPicker.pick`）+ 偏好持久化；项目列表与新建/删除。
8. **T7 编辑器与三栏**：大纲、Markdown 编辑器（明确选型与理由，避免 TipTap JSON）、防抖自动保存 + 冲突提示、字数、完成度/格式问题面板。
9. **T8 会话集成**：保留 Session（`ctx.sessions.retain`）→ `SessionProvider` → 内嵌 `conversation.content`；会话列表/新建（`agentPreset: 'thesis'`）/绑定/切换；`thesis.conversation` 子 slot；聊天分栏宽度持久化。
10. **T9 端到端与打包**：临时 thesisHome 夹具跑 create→write→confirm→export→remove 全链路；zip/tarball 校验；locale 完整性；卸载后无残留注册。

每个任务附「不要做什么」：不得引入非 baseline 客户端运行时依赖；不得在 client 重新实现格式规则；不得把绝对路径放进 URL 或 Remote 参数；不得提交。

### 5. `04-acceptance.md` — 验收清单

- 功能验收：首次指定目录、重启后恢复、Agent 写入后编辑器刷新、并发冲突提示、确认后锁定与重开、docx 打开后字体/标题符合 GB/T 7713 默认值、导出文件落在 `exports/`。
- 工程验收：`build`、`typecheck`、`test`、`verify:types`、`npm pack` + `validate:tarball` 全绿；client bundle 满足 Module Loader 契约；`peerDependencies` 覆盖 host bundle 所有 `@deepseek-ai/*`。
- 需要用户手工执行的部分单独列出（真实安装、真实 UI smoke），与自动验证分开。

## 实施步骤

1. 在插件仓库创建 `docs/thesis/`，按上述顺序写入 5 个文件（README → design → contracts → tasks → acceptance）。
2. 文档内的类型/签名以本计划的「已核实事实」为准；不确定的 API（如 `ctx.sessions.create` 的精确参数、`ResourceProtocolMap` 是否必需）标注「T0/T8 首个动作：在平台源码中确认签名」，不让实现 agent 猜。
3. 完成后自查：每份文档不含历史叙述、不重复平台文档已有内容（改为引用路径）、每个契约都有对应验收项。
4. 不修改平台仓库，不修改插件仓库代码，不安装依赖，不提交。

## 验证

- 通读 `03-tasks.md`：任意一个任务都应能被一个不了解上下文的 agent 独立执行，且知道改哪些文件、跑什么命令、怎样算完成。
- 交叉检查 `02-contracts.md` 与 `03-tasks.md`：contracts 中每个 Remote 方法/工具都在某个任务中实现并被测试覆盖。
- 交叉检查与平台事实：所有运行时 import 均属于 `peerDependencies` 且不落进 client baseline 之外的打包路径。
