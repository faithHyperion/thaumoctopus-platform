# 账号统一与首用引导 设计文档集

版本：v0.1 草案
日期：2026-12-30
状态：待评审
关联：[workbench-backend-prd.md](../workbench-backend-prd.md)、[platform-decisions.md](../platform-decisions.md)

## 文档索引与阅读顺序

| 文件 | 内容 | 主要读者 |
|---|---|---|
| [01-architecture.md](01-architecture.md) | 身份架构、三侧边界、核心流程、安全边界 | 架构评审、后端与客户端 agent |
| [02-contracts.md](02-contracts.md) | 新增/变更 API 精确签名、数据模型、注入契约、错误码 | 后端与客户端 agent |
| [03-prd.md](03-prd.md) | 引导卡片、launcher 账号行、账户页、智水卡片的交互与状态 | 客户端 agent、产品评审 |
| [04-tasks.md](04-tasks.md) | 施工单，逐任务的执行依据 | 施工 agent（唯一派工依据） |

派工时只发对应任务的 04-tasks 条目加本文档集的引用；01–03 作参考，避免一次性全量文档导致信息截断。端到端验证由用户本人执行，AI 只交付单元测试与静态检查。

## 已拍板决策摘要

1. **主账号 = workbench 账号**，是唯一用户身份；new-api 作为影子计费账号，由 workbench-backend 经 new-api 管理 API 自动供给（建用户、签 token、查用量），用户不直接接触 new-api。
2. new-api 管理凭据只存 workbench-backend 服务端加密存储，永不下发客户端；new-api 源码不可改，但其管理/用户 API 可用。
3. **首启引导 = 主界面内嵌引导卡片**（未登录时醒目引导），不做独立向导、不做深链浏览器注册。
4. **注册 = 客户端内嵌表单**；workbench-backend 新增公开注册 API。注册不送额度（防滥用），智水使用权按权益发放（会员/白名单/兑换码），兑换码复用现有 RedeemDialog。
5. **launcher「更多」菜单加账号行**：未登录显示「登录智水」引导态；已登录显示用户名 + 余额 + 刷新小按钮；整行点击进账户页。
6. **账户页 = 原生壳**（会员等级/插件权益/余额摘要，数据经 workbench 代理 new-api）**+ WebView 内嵌门户用量模块**（一次性短时效 ticket 自动登录，用户不跳浏览器）。
7. **设置 → 模型页常驻「智水卡片」**兜底：显示自动注入凭据状态，可手动粘贴 Key 覆盖（手动覆盖优先于自动注入）。
8. **登录后自动注入**：workbench-backend 下发 new-api token + 网关地址，客户端写入模型设置；登出时恢复注入前状态。
9. **门户 ticket 流**：客户端（已登录）→ workbench 签 ticket → WebView 打开门户用量页带 ticket → 门户前端拿 ticket 调 workbench 校验 → workbench 代登录 new-api 返回会话 → 门户正常渲染。
10. 文案原则：面向非技术用户不暴露「插件」「API Key」等技术术语；智水卡片的「粘贴 Key」为用户明确决定，保留。

## 非目标

- 不改 new-api 源码；
- 不改 DSH 官方源码（全部落在 `packages/thaumoctopus/*`、`profiles/*`、插件仓库与 workbench-backend）；
- **不动 `controlPlaneUrl` 硬编码默认值**（`packages/thaumoctopus/platform-bridge/src/index.ts` 中默认 `http://152.136.247.136:52001`）——该项为早期硬编码旧债，涉及此前设计，本设计文档集暂缓处理，后续单独立项；
- 不做独立首启向导、不做深链浏览器注册；
- 不做支付与订单、会员购买流程（会员权益发放沿用管理端手工指定 + 兑换码）。

## 派工归属

| 侧 | 执行方 | 仓库/位置 |
|---|---|---|
| 后端（T-B*） | workbench agent | workbench-backend 仓库（152 服务器） |
| 客户端（T-C*） | 本仓库施工 agent | `packages/thaumoctopus/*` |
| 门户（T-P*） | 用户自研 new-api 前端 | 门户前端仓库 |
| 端到端验证（T-V） | 用户本人 | 手工执行，交付时列出待验证项 |