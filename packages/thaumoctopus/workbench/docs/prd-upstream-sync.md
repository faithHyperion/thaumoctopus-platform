# PRD：Workbench 上游同步收尾

- 状态：待实现
- 仓库：`thaumoctopus-platform`
- 范围：`packages/thaumoctopus/workbench`
- 日期：2026-12-03

## 1. 背景

平台已同步到上游 `0.2.3-alpha.3`，完整构建 10 个门禁全绿，workbench 的类型与加载契约已合规。但仍存在四类与新版本不一致的问题：

1. CSS 语义 token 仍使用旧前缀 `--dsh-*`，这些变量在当前 `ui-theme` 中不存在，颜色全部落到硬编码 fallback，主题与暗色模式失效。
2. `react` 仍是 `^18.2.0`，官方客户端包已统一到 React 19。
3. 存在未使用的 `semver` devDependency。
4. 上游新增了 pnpm 构建脚本审批协议（`pendingBuilds` / `approvedBuilds`），工作台尚未接入，插件依赖含安装脚本时用户无法完成安装。

## 2. 目标

- 让工作台样式真正使用官方主题 token，恢复亮/暗色与品牌色。
- 工具链与官方客户端包对齐。
- 清理陈旧依赖与本地构建残留。
- 为安装/更新补上构建脚本审批闭环（方案 B：显式确认后重试）。

### 非目标

- 不修改 DSH 上游包与 `packages/boot/plugin-manager`。
- 不调整工作台的信息架构与视觉设计。
- 不处理 `stale-approval` 的自动恢复（只做提示与一次性刷新，见 R5）。
- 不涉及后台项目与插件仓库。

## 3. 需求

### R1 迁移主题 token

文件：`src/client/WorkbenchPage.module.css`

- 把全部 `--dsh-*` 语义色变量替换为 `--dsw-alias-*`，并删除所有 hex fallback。
- 映射基线（按 `docs/web-styling.md` 与 `packages/client/ui-theme/src/styles/` 中的实际定义选择）：

| 旧变量 | 新 token |
| --- | --- |
| `--dsh-bg` | `--dsw-alias-bg-base` |
| `--dsh-bg-raised` | `--dsw-alias-bg-layer-1`（面板）或 `--dsw-alias-bg-layer-2`（卡片） |
| `--dsh-bg-hover` | `--dsw-alias-interactive-bg-hover` |
| `--dsh-border` | `--dsw-alias-border-l2`，弱分隔用 `border-l1`，强调用 `border-l3` |
| `--dsh-text` | `--dsw-alias-label-primary` |
| `--dsh-text-secondary` | `--dsw-alias-label-secondary` |
| `--dsh-text-tertiary` | `--dsw-alias-label-tertiary` |
| `--dsh-danger` | `--dsw-alias-state-error-primary`；hover 用 `--dsw-alias-interactive-bg-hover-danger` |
| 弹窗遮罩 `rgba(23,30,34,.42)` | `--dsw-alias-bg-overlay` |

- 状态徽标：成功态用 `--dsw-alias-state-success-primary` / `-secondary`；当前没有 warning 语义 alias，改用 `bg-layer-2` + `label-secondary`，或在 `ui-theme` 中新增 token，**禁止新增硬编码色值**。
- 第 319–330、340、349、360 行等处的字面量颜色必须消除；阴影颜色若确实没有对应 token，可保留现有 `rgba`，但需在 PR 说明原因。
- 不要改动 `--dsh-font-*`、`--dsh-scrollbar-*` 等仍然存在的变量。

验收：亮色/暗色主题切换时工作台面板、卡片、弹窗、状态徽标颜色全部跟随主题；CSS 中不再出现 `--dsh-bg`、`--dsh-border`、`--dsh-text*`、`--dsh-danger`。

### R2 升级 React 19

文件：`package.json`

- `react` 从 `^18.2.0` 改为 `^19.3.1`。
- 新增 `react-dom` `^19.3.1` 到 `devDependencies`。
- 不在包内声明 `@types/react` / `@types/react-dom`（官方规则：只在根清单声明）。
- 若测试出现 React 19 的 `act` 警告，修正测试驱动方式，不要压制警告。

### R3 删除未使用的 `semver`

- `src/`、`tests/`、`tsdown.config.ts` 均无引用，从 `devDependencies` 移除。
- 移除后运行依赖校验，确认没有其他代码依赖它。

### R4 清理本地构建残留

- `lib/` 已被 `.gitignore` 忽略，本条不产生提交内容。
- 删除 `packages/thaumoctopus/workbench/lib`（含 `tsbuildinfo`）后重新构建，确认 `lib/types/client/plugin-failure.*` 等无源文件的产物不再生成。
- 在交付说明中记录已执行，不要提交 `lib/`。

### R5 构建脚本审批（方案 B）

背景：上游安装/更新结果会返回 `pendingBuilds`（pnpm 拦下的安装脚本包名），调用方必须显式传 `approvedBuilds` 才会执行，且授权对该 profile 持久生效。

行为要求：

1. **安装失败且 `pendingBuilds` 非空**：不直接显示通用失败，而是进入“待审批”状态，弹出确认框。
2. **确认框内容**：列出完整包名；说明这些包将执行安装脚本（可能运行任意代码），授权对当前用户 profile 持久生效；提供“允许并重试”“取消”。
3. **允许**：用同一 `requestId` 重新调用安装，附加 `approvedBuilds: pendingBuilds`，其余参数（`registry`、`authToken`、`saveExact`）保持不变。
4. **取消**：保持失败状态，不写入任何授权；用户可再次点击安装重新触发。
5. **更新流程**：同样支持审批；重试时在 `updateBundle` 中附加 `approvedBuilds`，并保留 `registry`、`authToken`、`restoreAuthToken`、`requestId`。若更新失败且发生回滚，提示中必须包含已恢复的版本号。
6. **安全边界**：不得自动批准，不得使用通配符，不得把 `pendingBuilds` 静默写入配置。
7. **错误刷新**：若返回 `stale-approval` 一类错误，去掉 `approvedBuilds` 重跑一次以刷新 pending 列表，再重新展示确认框。

状态与界面：

- `catalog-controller` 暴露待审批状态（操作类型、插件、包名列表、requestId）。
- `WorkbenchCatalog` 用现有 `Modal` 渲染确认框。
- 新增 locale key（zh/en 同步）：`buildApprovalTitle`、`buildApprovalBody`、`buildApprovalPackages`、`buildApprovalAllow`、`buildApprovalCancel`。
- 确认框打开期间，对应插件的操作按钮保持禁用。

测试（`tests/workbench-catalog-controller.client.spec.ts` 为主）：

- 失败结果含 `pendingBuilds` → 进入待审批状态且不显示最终失败。
- 允许 → 第二次调用包含 `approvedBuilds` 与相同 `requestId`。
- 取消 → 不再调用安装，且没有授权参数。
- 更新路径 → 重试保留 `restoreAuthToken`。
- 空 `pendingBuilds` 的普通失败 → 维持现有错误展示。

## 4. 验收标准

- 主题：亮/暗色下工作台无写死颜色，切换即时生效。
- 版本：`react` / `react-dom` 为 `^19.3.1`，包内无 React 类型包。
- 依赖：`semver` 已移除，依赖校验通过。
- 审批：模拟 `pendingBuilds` 的安装与更新都能完成“确认 → 重试成功”，取消路径不产生授权。
- 门禁通过：
  - `pnpm exec tsc -b packages/thaumoctopus/workbench/tsconfig.json`
  - 工作台相关 vitest 用例
  - `pnpm run verify-client-packages`
  - `pnpm run verify-client-ui-i18n`
  - `pnpm run verify-package-dependencies`
  - `pnpm run build:artifacts`

## 5. 交付物

- `src/client/WorkbenchPage.module.css`
- `src/client/catalog-controller.ts`
- `src/client/WorkbenchCatalog.tsx`
- `src/client/locales.ts`
- `package.json`
- `tests/workbench-catalog-controller.client.spec.ts`（及其他受影响的 spec）

## 6. 风险

- token 映射存在语义判断（面板层级的 l1/l2/l3），需对照 `ui-theme` 现有组件用法，避免对比度不足。
- 审批授权是持久且可执行代码的能力，界面文案必须明确后果，不能弱化为普通“重试”。
- React 19 可能暴露测试中的隐式 `act` 问题，需修测试而不是忽略。
