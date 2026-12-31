# 02 接口契约：账号统一与首用引导

版本：v0.1 草案
日期：2026-12-30
状态：待评审

约定：所有 HTTP 接口经域名 `https://thaumoctopus.i-guazu.cn` 反代到 152:52011（用户面监听）。请求/响应均为 JSON；业务错误返回稳定 `code` 与用户可读 `message`（沿用 workbench-backend 现有约定）。除标注公开外，接口要求 `Authorization: Bearer <access token>`。

## 1. workbench-backend 新增/变更接口

### 1.1 POST /v1/auth/register（新增，公开）

请求：

```json
{ "email": "user@example.com", "password": "********", "inviteCode": "可选" }
```

- 密码最短 8 位（与客户端 RegisterForm 现校验一致）；
- 邀请码启用与否由服务端配置决定；未启用时字段忽略；
- 成功返回与 login 相同的会话结构，注册即登录。

响应 201：

```json
{
  "accessToken": "...",
  "refreshToken": "...",
  "user": { "id": 1, "email": "...", "plan": "free", "role": "user", "status": "active" }
}
```

错误：`email_taken`、`weak_password`、`invite_invalid`、`rate_limited`。

### 1.2 GET /v1/account/summary（新增）

账户摘要，供 launcher 账号行与账户页原生壳使用。后端聚合 new-api 用量结果并做短 TTL 缓存（建议 60s），客户端另带手动刷新按钮。

响应 200：

```json
{
  "user": { "id": 1, "email": "...", "plan": "free", "role": "user", "status": "active" },
  "memberTier": "none | basic | pro",
  "zhishuiAccess": { "ready": true, "balance": { "amount": 374.04, "currency": "CNY" } },
  "entitlements": { "pluginFeatures": ["paper-assistant"] }
}
```

- `zhishuiAccess.ready=false` 表示影子账号未就绪，客户端展示「准备中」；
- `balance` 来自 new-api 用户额度接口，缓存过期即回源。

### 1.3 GET /v1/account/usage（新增）

用量聚合摘要（原生壳展示用，明细走门户 WebView）。

响应 200：

```json
{
  "totalSpent": 12.5,
  "currency": "CNY",
  "requestCount": 1234,
  "tokenConsumed": 5678901,
  "period": { "from": "2026-12-01T00:00:00Z", "to": "2026-12-30T00:00:00Z" }
}
```

### 1.4 POST /v1/account/portal-ticket（新增）

签发门户一次性 ticket。

请求：`{ "target": "usage" }`（当前仅支持 usage 模块）。

响应 200：

```json
{ "ticket": "随机不透明串", "portalUrl": "https://门户域名/usage?ticket=...", "expiresAt": "...", "expiresIn": 120 }
```

约束：一次性、≤2 分钟有效、绑定用户 ID；`POST /v1/portal/auto-login` 校验成功即作废。

### 1.5 POST /v1/portal/auto-login（新增，公开但凭 ticket）

供门户前端调用，不在用户面 Bearer 体系内。

请求：

```json
{ "ticket": "...", "client": "portal-frontend" }
```

响应 200：

```json
{ "session": { "...new-api 会话字段（沿用门户现有登录响应结构）..." } }
```

后端流程：校验 ticket（存在、未过期、未用、client 匹配）→ 取用户影子账号 → 以管理凭据向 new-api 换取该用户会话 → 标记 ticket 已用 → 返回。错误：`ticket_invalid`、`ticket_expired`、`ticket_used`、`shadow_account_unavailable`。

### 1.6 GET /v1/account/zhishui-credential（新增）

登录后客户端拉取智水注入凭据。

响应 200：

```json
{ "baseUrl": "https://智水网关地址", "token": "new-api 签发的用户 token", "expiresAt": "...", "managed": true }
```

- 影子账号未就绪时返回 202 + `{ "ready": false }`，客户端展示「准备中」并稍后重试；
- token 由后端用影子账号向 new-api 签发，短时效；客户端在过期前重拉。

### 1.7 POST /v1/account/redeem（新增）

请求：`{ "code": "XXXX-XXXX" }`

响应 200：

```json
{ "granted": { "memberTier": "basic", "quotaAmount": 0 }, "message": "兑换成功" }
```

错误：`code_invalid`、`code_used`、`code_expired`、`code_not_applicable`。核销写审计事件。

### 1.8 现有接口变更

- `GET /v1/me`：响应增加 `memberTier`、`zhishuiAccessReady` 字段（新增字段，不破坏现有消费方）；
- `POST /v1/auth/login`：响应结构不变；客户端在登录成功后自行调 1.6。

## 2. 数据模型扩展（workbench-backend）

```text
users             增加 member_tier（默认 'none'）、zhishui_status（'pending'|'ready'|'disabled'）
zhishui_accounts  (id, user_id, new_api_user_id, new_api_username, status, created_at, updated_at)
portal_tickets    (id, user_id, ticket_hash, target, client, expires_at, used_at, created_at)
redeem_codes      (id, code_hash, member_tier_grant, quota_grant, expires_at, used_by, used_at, created_at)
redeem_redemptions (id, code_id, user_id, occurred_at)   -- 核销审计
```

约束：ticket 与兑换码只存哈希；`zhishui_accounts` 对 `user_id` 唯一；new-api 管理凭据不入数据库明文，走加密配置（环境变量或加密列，二选一由后端 agent 定，见 T-B2）。

## 3. new-api 管理对接契约（服务端内部）

workbench-backend 以管理凭据调用 new-api 现有管理 API，能力需求（具体端点以 new-api 实际版本为准，由 T-B2 施工时核实）：

| 能力 | 用途 |
|---|---|
| 创建用户 | 注册/首次登录时建影子账号 |
| 查询用户 | 对账、存在性检查 |
| 为用户签 token | 1.6 智水凭据下发 |
| 查询用户额度/用量 | 1.2/1.3 聚合 |

对接模块要求：管理凭据启动时加载并加密持有；所有调用带超时与重试；失败不抛出到主流程，记录 `zhishui_status` 待补偿。

## 4. platform-bridge 新增 Remote

`packages/thaumoctopus/platform-bridge`（Host 服务，Typert Remote）新增：

```ts
/** 注册新账号并直接登录。 */
register(email: string, password: string, inviteCode?: string): Promise<ControlPlaneUser>

/** 账户摘要（launcher 账号行、账户页原生壳）。 */
accountSummary(): Promise<AccountSummary>

/** 用量聚合摘要。 */
accountUsage(): Promise<AccountUsage>

/** 签发门户 ticket 并返回可打开的门户 URL。 */
portalTicket(target: 'usage'): Promise<PortalTicket>

/** 拉取智水注入凭据；未就绪返回 ready=false。 */
zhishuiCredential(): Promise<ZhishuiCredentialResult>

/** 兑换码核销。 */
redeem(code: string): Promise<RedeemResult>
```

新增 wire 类型放 `src/types.ts`：`AccountSummary`、`AccountUsage`、`PortalTicket`、`ZhishuiCredentialResult`（`{ ready: true; baseUrl; token; expiresAt } | { ready: false }`）、`RedeemResult`。`ControlPlaneUser` 不变。

客户端 `control-plane.ts` 的 `ControlPlaneClient` 同步透传上述方法（沿用现有 `call()` 包装）。

## 5. 注入契约（客户端模型设置写入）

写入口：DSH 模型设置走 Settings namespace 视图 + credentials 引用（`packages/client/ui-settings-models/src/client/store.ts` 现状：行配置在 Settings，api-key 经 `remote.credentials.describe` 以引用读取，`apiKeyEnv` 字段指向凭据名）。**精确写入 API（Settings 写方法名、credentials 写方法名）由 T-C5 施工首动作确认**，本节只定行为契约：

1. **managed 条目**：注入器写入一个由二开包管理的模型提供方条目（命名固定，如 `thaumoctopus-zhishui`），其 api-key 引用指向 platform-bridge 维护的凭据记录；token 更新时只改凭据记录，不动条目；
2. **手动覆盖优先**：用户经智水卡片粘贴自己的 Key 后，注入器不再写 managed 条目为激活态；智水卡片显示覆盖态；用户清除覆盖后恢复自动注入；
3. **登出恢复**：注入前记录被影响的设置快照（仅 managed 相关键），登出时恢复；用户手动配置不受影响；
4. **幂等**：重复登录/刷新不产生重复条目；
5. 覆盖态与恢复态均存 credentials store（`credentialKey('thaumoctopus-platform-bridge', ...)` 命名空间下），不污染 DSH 官方设置键。

## 6. 门户 ticket 契约（门户前端侧）

- 门户用量页支持从 query 读取 `ticket`；
- 存在 ticket 时：调 `POST /v1/portal/auto-login`（携 ticket 与固定 client 标识）→ 成功后按门户现有登录态建立会话并渲染用量页，URL 去除 ticket；
- 失败时回落到门户正常登录页，展示「请重新登录」；
- 门户地址由客户端 WebView 白名单配置提供（见 03-prd.md 账户页），不硬编码在门户侧。

## 7. 错误码表（新增部分）

| code | HTTP | 含义 | 客户端呈现 |
|---|---|---|---|
| `email_taken` | 409 | 邮箱已注册 | 「该邮箱已注册，请直接登录」 |
| `weak_password` | 400 | 密码强度不足 | 「密码至少 8 位」 |
| `invite_invalid` | 400 | 邀请码无效 | 「邀请码无效」 |
| `rate_limited` | 429 | 请求过频 | 「操作太频繁，请稍后再试」 |
| `shadow_account_unavailable` | 503 | 影子账号未就绪 | 「智水准备中」（非错误弹窗） |
| `ticket_invalid` / `ticket_expired` / `ticket_used` | 400/410 | ticket 校验失败 | 门户回落登录页 |
| `code_invalid` / `code_used` / `code_expired` / `code_not_applicable` | 400 | 兑换码问题 | 兑换弹窗内提示 |

## 8. 兼容性

- 全部为新增接口/字段，现有 `/v1/auth/*`、catalog、install-grants 不动；
- platform-bridge 新 Remote 为增量方法，现有 `getState/login/logout/catalog/pluginVersions/installGrant` 签名不变；
- `GET /v1/me` 新增字段属加性变更，旧客户端忽略即可。