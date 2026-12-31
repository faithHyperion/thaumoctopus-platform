# 04 施工单：账号统一与首用引导

版本：v0.1 草案
日期：2026-12-30
状态：待评审

**本文件是唯一派工依据。** 每次派工只发单个任务条目 + 对 [02-contracts.md](02-contracts.md) / [03-prd.md](03-prd.md) 相应章节的引用；接口签名以 02 为准，交互状态以 03 为准。执行顺序：T-B1 → T-B2 → T-B3/T-B4（可并行）→ T-C1 → T-C2/T-C3/T-C4（可并行）→ T-C5 → T-P1 → T-V。

通用约束（适用于所有任务）：

- 不改 DSH 官方源码、不改 new-api 源码；
- 不动 `packages/thaumoctopus/platform-bridge/src/index.ts` 中 `controlPlaneUrl` 的硬编码默认值（旧债暂缓，另行立项）；
- 提交后仅本地保留，不推送远端；
- AI 交付单元测试与静态检查（`pnpm run test`、`typecheck`、`lint`），端到端验证归 T-V（用户手工）。

---

## T-B1 注册 API（后端）

**执行方**：workbench agent（workbench-backend 仓库）

**目标**：落地 `POST /v1/auth/register`（公开），注册即登录；同步触发影子账号供给请求（失败不阻塞，记录待供给状态）。

**涉及文件**：workbench-backend 认证模块（register handler、用户创建）、迁移脚本（`users` 增加 `member_tier`、`zhishui_status`；新建 `zhishui_accounts` 表）、配置（邀请码开关、密码最小长度）、限流中间件复用。

**依赖**：无（首个任务）。影子账号供给的实际调用在 T-B2 完成后接通；T-B1 先落库 `zhishui_status='pending'`。

**接口契约**：[02-contracts.md §1.1](02-contracts.md)、错误码 §7、数据模型 §2。

**验收**：

1. 单测：正常注册返回会话结构；重复邮箱 409 `email_taken`；弱密码 400；邀请码无效 400（启用时）；限流生效；
2. 迁移可重复执行（幂等），`zhishui_accounts` 对 user_id 唯一约束生效；
3. 现有 `/v1/auth/login` 等测试不回归。

**不要做**：不实现 new-api 调用（T-B2）；不加注册送额度逻辑；不动现有登录/refresh 语义。

---

## T-B2 new-api 管理对接模块（后端）

**执行方**：workbench agent

**目标**：实现影子账号供给与对账模块：管理凭据加密持有、创建影子账号、状态对账、待供给补偿重试。管理凭据经环境变量注入（如 `NEW_API_BASE_URL`、`NEW_API_ADMIN_TOKEN`），加密存储方式（加密列 vs 仅环境注入）由本任务确定并在 PR 说明。

**涉及文件**：workbench-backend 新建 `internal/zhishui`（或同层命名）模块、配置加载、`zhishui_accounts` 表访问、启动时对账钩子。

**依赖**：T-B1（表与状态字段）。

**接口契约**：[02-contracts.md §3](02-contracts.md)。new-api 实际管理端点以部署版本为准，施工时先核实（建用户/查用户/签 token/查额度四能力），核实结果记录在 PR 说明。

**验收**：

1. 单测：供给成功写 `zhishui_status='ready'` + 映射行；new-api 不可达时状态保持 `pending` 且不抛入主流程；对账钩子对「库里有映射但 new-api 无账号」重建；
2. 管理凭据不出现在任何日志与响应中（测试断言）；
3. 所有外部调用带超时。

**不要做**：不实现 §1.6 凭据下发接口（T-B3 顺带）；不实现 ticket（T-B3）；不改 new-api 任何代码。

---

## T-B3 智水凭据下发 + 门户 ticket + auto-login（后端）

**执行方**：workbench agent

**目标**：落地三个接口：`GET /v1/account/zhishui-credential`（未就绪返回 202 ready=false；就绪则用影子账号向 new-api 签 token 返回）、`POST /v1/account/portal-ticket`、`POST /v1/portal/auto-login`（校验 ticket → 代登录 new-api → 返回会话 → ticket 作废）。

**涉及文件**：账户 handler、`portal_tickets` 表迁移、new-api 对接模块复用（T-B2）、公开路由注册（auto-login 在用户面监听、不要求 Bearer）。

**依赖**：T-B2。

**接口契约**：[02-contracts.md §1.4–§1.6](02-contracts.md)、ticket 约束 §5.1。

**验收**：

1. 单测：就绪用户拿 token；未就绪用户得 202；token 请求失败返回 503 `shadow_account_unavailable`；
2. ticket 单测：签发→校验成功→二次校验 `ticket_used`；过期 `ticket_expired`；他人 ticket `ticket_invalid`；
3. auto-login 无 Bearer 也能调（ticket 即凭证），但伪造/过期 ticket 全被拒。

**不要做**：不做账户摘要聚合（T-B4）；ticket 时效固定走配置项，不硬编码魔法数。

---

## T-B4 账户摘要/用量聚合 + 兑换码（后端）

**执行方**：workbench agent

**目标**：落地 `GET /v1/account/summary`、`GET /v1/account/usage`（聚合 new-api 额度/用量，短 TTL 缓存）与 `POST /v1/account/redeem`（`redeem_codes`/`redeem_redemptions` 表、核销审计、权益发放）。`GET /v1/me` 增加 `memberTier`、`zhishuiAccessReady` 字段。

**涉及文件**：账户 handler、迁移（redeem 两表）、new-api 用量查询对接、缓存层、审计事件写入。

**依赖**：T-B2。与 T-B3 可并行。

**接口契约**：[02-contracts.md §1.2、§1.3、§1.7、§1.8](02-contracts.md)、数据模型 §2。

**验收**：

1. 单测：summary 聚合余额/会员/权益；new-api 失败时 summary 仍返回 user 部分且 balance 标记不可得；缓存命中不重复回源；
2. 兑换码单测：有效码发放权益并记审计；重复使用/过期/不适用各返回对应错误码；
3. `/v1/me` 新字段为加性变更，旧响应消费方测试不回归。

**不要做**：不做管理端兑换码批量生成页面（本期码由部署方 SQL/脚本发放，如需管理端页面另行立项）；不做支付。

---

## T-C1 platform-bridge 新 Remote（客户端）

**执行方**：本仓库施工 agent

**目标**：`packages/thaumoctopus/platform-bridge` 新增 6 个 Remote：`register`、`accountSummary`、`accountUsage`、`portalTicket`、`zhishuiCredential`、`redeem`；`src/types.ts` 增加对应 wire 类型；`packages/thaumoctopus/workbench/src/client/control-plane.ts` 透传。

**涉及文件**：`packages/thaumoctopus/platform-bridge/src/index.ts`、`src/types.ts`、`tests/bridge.spec.ts`、`packages/thaumoctopus/workbench/src/client/control-plane.ts`。

**依赖**：T-B1–B4 接口定稿（契约以 02 为准，可先按契约开发 + mock 测试，联调归 T-V）。

**验收**：

1. `bridge.spec.ts` 新增各方法：正常路径、401 自动 refresh 路径、错误 message 透传；
2. 新 Remote 方法带 JSDoc `@param`/`@returns`（`verify-export-jsdoc`）；
3. `pnpm run typecheck && pnpm run lint && pnpm run test` 通过；
4. 会话仍只存 credentials store，无新增全局状态。

**不要做**：不改 `controlPlaneUrl` 默认值；不改现有 6 个 Remote 签名；不在 bridge 内做注入逻辑（T-C5）。

---

## T-C2 注册表单接通（客户端）

**执行方**：本仓库施工 agent

**目标**：`RegisterForm.tsx` 从 stub 改为调 `bridge.register()`，成功即登录（回到已登录态）；邀请码字段按服务端配置显隐（无配置能力时先隐藏，留注释说明）；失败按错误码映射文案（03 §4.3）。

**涉及文件**：`packages/thaumoctopus/workbench/src/client/RegisterForm.tsx`、`WorkbenchPage.tsx`（注册成功回调接登录态）、`locales.ts`（新增/调整文案）、`tests/workbench-account.client.spec.tsx`。

**依赖**：T-C1。

**验收**：

1. 客户端测试：提交成功路径触发 login 态切换；`email_taken` 显示「该邮箱已注册」并引导登录；弱密码前端校验保留；
2. 文案全部走 `t()`，无硬编码；
3. 现有注册 stub 测试按新行为改写（测试描述行为，不描述旧实现）。

**不要做**：不新增邮箱验证码流程；不改登录表单。

---

## T-C3 launcher 账号行（客户端）

**执行方**：本仓库施工 agent

**目标**：`packages/thaumoctopus/brand` Launcher 菜单顶部增加账号行：未登录「登录智水」（点击打开登录面板——经 workbench 面板打开机制，具体路由方式施工时核实 WorkbenchPage 的打开入口）；已登录显示用户名 + 余额 + 行内刷新；整行点击进账户页（账户页本体在 T-C4，本任务先接通到现有账户视图或占位）。

**涉及文件**：`packages/thaumoctopus/brand/src/client/Launcher.tsx`、`locales.ts`、brand 对 platform-bridge 的依赖声明（如需）、`tests/` 相应 spec。

**依赖**：T-C1。与 T-C2/T-C4 可并行。

**验收**：

1. 测试覆盖 03 §3 四态（未登录/已登录/加载中/失败隐藏余额）；
2. 刷新按钮仅重拉 summary，不触发整页刷新；
3. 菜单项 id 稳定，注册仍走 `ctx.effect()` 可释放。

**不要做**：账号行不放退出登录；不出现技术术语。

---

## T-C4 账户页重构：原生壳 + WebView 门户嵌入（客户端）

**执行方**：本仓库施工 agent

**目标**：重构 `AccountPanel.tsx` 为 03 §5 的账户页：原生壳（真实 summary/usage 替换 `ACCOUNT_MOCK`、会员徽章、权益清单、兑换）+「查看用量明细」→ `portalTicket()` → WebView 打开门户用量页；RedeemDialog 接 `redeem()`；WebView 域名白名单为 profile 配置项（`Config` 字段，经 cordis.yml 可改，不设硬编码默认域名以外的魔法值）。

**涉及文件**：`packages/thaumoctopus/workbench/src/client/AccountPanel.tsx`、`RedeemDialog.tsx`、`WorkbenchPage.tsx`、新增 WebView 嵌入组件（DSH 客户端 WebView 能力是否存在及用法，施工首动作核实；若客户端无现成 WebView 原语，报告并等待决策，不得自造跨进程桥）、`locales.ts`、mock.ts（移除或降级）、tests。

**依赖**：T-C1、T-C2（兑换与登录态）。

**验收**：

1. 测试覆盖 03 §5 各状态与 §7 异常态（ticket 失败重试、余额失败占位）；
2. mock 数据路径删除，余额/用量全部走 bridge；
3. WebView URL 仅接受白名单域；ticket 出现在 URL query 但不落日志。

**不要做**：不在原生壳重做用量明细图表；不改 sidebar 挂载顺序（order 20）。

---

## T-C5 智水注入器 + 模型页智水卡片（客户端）

**执行方**：本仓库施工 agent

**目标**：实现 02 §5 注入契约与 03 §6 智水卡片。登录后调 `zhishuiCredential()`，写入 managed 模型条目（Settings namespace + credentials 引用）；登出恢复快照；手动 Key 覆盖优先且重启保持。智水卡片注册到 `settings.models.provider-card` keyed slot。

**涉及文件**：新增注入器模块（`packages/thaumoctopus/` 下合适包，或 workbench 内新模块——归属施工时按「业务规则放独立包」原则定）、`settings.models.provider-card` 注册组件、智水卡片 locales、bridge 凭据记录扩展（覆盖态存储）、tests。

**依赖**：T-C1、T-B3（联调）；**施工首动作**：核实 `packages/client/ui-settings-models` 的 Settings 写 API 与 credentials 写 API 精确签名（store.ts 只读路径已知：`remote.credentials.describe`；写路径需确认），核实结果记入 PR 说明后再动工。

**验收**：

1. 测试覆盖 02 §5 五条行为契约：managed 写入幂等、手动覆盖优先、登出恢复、token 更新只改凭据记录、覆盖态重启保持；
2. 智水卡片覆盖 03 §6 五态；
3. 注入失败不弹全局错误，仅卡片状态 + 重试；
4. 不写 DSH 官方设置键之外的私有键（凭据一律走 credentials store）。

**不要做**：不改 `ui-settings-models` 官方源码（只用其公开 slot）；不做多提供方管理；「粘贴 Key」入口不扩散到其他页面。

---

## T-P1 门户 ticket 自动登录入口（门户前端）

**执行方**：用户自研 new-api 前端（本 agent 不执行，仅提供契约）

**目标**：门户用量页支持 query ticket 自动登录：检测 ticket → 调 `POST /v1/portal/auto-login` → 建立门户会话 → 渲染用量页并去除 URL 中 ticket；失败回落门户登录页。

**接口契约**：[02-contracts.md §1.5、§6](02-contracts.md)。

**验收**：ticket 有效进入用量页；ticket 无效/过期/已用回落登录页并提示「请重新登录」；正常无 ticket 访问不受影响。

**不要做**：不改门户其他页面；不把 ticket 存 localStorage。

---

## T-V 端到端手工验证（用户本人执行）

**执行方**：用户

前置：T-B*、T-C*、T-P1 全部完成并部署（后端 152、客户端新包）。

验证清单：

1. 全新环境启动客户端 → 首启引导卡片出现 → 内嵌注册新账号 → 注册成功即登录；
2. 注册后模型页智水卡片进入「准备中」→ 稍后变「智水已就绪」，无需手动配置即可对话；
3. launcher 菜单账号行显示用户名 + 余额，刷新按钮更新余额；
4. 账户页：原生壳余额/权益/用量摘要正确；「查看用量明细」WebView 打开门户用量页且免登录；
5. 兑换码：有效码兑换成功并刷新权益；无效码提示正确；
6. 手动 Key：智水卡片粘贴自有 Key → 覆盖态 → 重启客户端仍为覆盖态且对话走自有 Key；「恢复自动」后回到智水；
7. 登出：账号行回引导态，智水卡片回「登录智水后可用」，重新登录后自动注入恢复；
8. 断网/弱网：各界面按 03 §7 异常态呈现，无全局崩溃弹窗；
9. 旧行为回归：插件目录浏览、安装、更新不受影响。