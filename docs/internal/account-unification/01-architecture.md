# 01 架构设计：账号统一与首用引导

版本：v0.1 草案
日期：2026-12-30
状态：待评审

## 1. 背景与目标

当前身份体系有两个平行入口：workbench 账号（插件目录、安装授权、权益）与 new-api 账号（智水模型网关的计费与用量）。用户需要分别注册、分别登录，且客户端拿到模型能力还要手动配置 API Key，对非技术用户不可用。

目标：

1. workbench 账号成为唯一用户身份，new-api 账号降级为其名下的影子计费账号，由服务端自动供给与维护；
2. 用户注册、登录、使用智水模型全程在客户端内完成，不跳浏览器、不见技术概念；
3. 首次启动即可被引导登录/注册，登录后模型能力自动可用（零配置）；
4. 用户能在客户端内查看余额、用量与会员权益，明细经内嵌门户展示；
5. 保留手动粘贴 Key 的兜底通道，满足自带 Key 的用户。

## 2. 身份架构

```text
┌────────────────────────────── 客户端（Thaumoctopus 桌面/壳）──────────────────────────────┐
│                                                                                          │
│  brand Launcher 菜单 ──▶ 账号行（登录引导 / 用户名+余额）──▶ 账户页                        │
│  首启引导卡片 ──▶ 登录/注册面板（platform-bridge Remote）                                   │
│  账户页 = 原生壳（余额/权益摘要） + WebView（门户用量页，ticket 自动登录）                    │
│  设置→模型页 = 智水卡片（自动注入状态 / 手动 Key 覆盖）                                     │
│                              │                                                            │
│                    platform-bridge（Host 侧，持有会话与 token）                            │
└──────────────────────────────┼───────────────────────────────────────────────────────────┘
                               │ HTTPS（经域名 thaumoctopus.i-guazu.cn → 152:52011）
┌──────────────────────────────▼───────────────────────────────────────────────────────────┐
│ workbench-backend（主账号服务 + 智水代理）                                                  │
│  · 用户身份：注册/登录/refresh/权益（users、memberTier、zhishuiAccess）                     │
│  · 影子账号供给：调 new-api 管理 API 建号/绑卡/查用量（凭据服务端加密存储）                   │
│  · 门户 ticket：签发一次性 ticket + 代登录 new-api 返回会话                                 │
│  · 凭据下发：登录态用户可取 new-api token + 网关地址                                        │
└──────────────────────────────┬───────────────────────────────────────────────────────────┘
                               │ 服务端内部（管理凭据，永不下发客户端）
┌──────────────────────────────▼───────────────────────────────────────────────────────────┐
│ new-api（影子计费账号体系，源码不可改，仅用其管理/用户 API）                                 │
│  · 每用户一个影子账号 + 智水 token（计费主体）                                              │
│  · 门户前端（用户自研）：ticket 自动登录入口 + 用量页                                        │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

要点：

- 客户端只认识 workbench-backend；new-api 的存在对客户端透明（除「粘贴 Key」兜底外不暴露）。
- new-api 影子账号与 workbench 用户一一对应，映射关系存 workbench-backend 数据库。
- 智水 token 是短时凭证，由 workbench-backend 按需用影子账号向 new-api 签发/续期，客户端每次启动或注入时拉取最新值。

## 3. 三侧边界

### 3.1 workbench-backend（Go 服务，152 服务器）

- 新增：公开注册 API、账户摘要/用量聚合 API、门户 ticket 签发与代登录、智水凭据下发、兑换码核销；
- 新增：new-api 管理对接模块（管理凭据加密存储、影子账号供给与对账）；
- 新增：`users` 权益字段（会员等级、智水访问权）与影子账号映射表；
- 不变：现有 `/v1/auth/*`、`/v1/workbench/catalog`、`/v1/entitlements/validate`、`/v1/registry/install-grants` 语义不变；注册接口从「后置」转为落地。

### 3.2 客户端（本仓库 packages/thaumoctopus/*）

- platform-bridge：新增 register/balance/usage/portalTicket/zhishuiCredential 等 Remote；会话与 token 管理沿用 credentials store；
- workbench 插件：注册表单接真接口、launcher 账号行、账户页（原生壳 + WebView 门户嵌入）、RedeemDialog 接核销接口；
- 智水卡片：注册到 `settings.models.provider-card`（keyed slot），展示注入状态并提供手动 Key 覆盖；
- 注入器：登录后把智水 token + 网关地址写入模型设置（Settings namespace + credentials 引用），登出恢复；手动覆盖优先。

### 3.3 门户前端（用户自研 new-api 前端）

- 新增 ticket 自动登录入口：接收 ticket，调 workbench-backend 校验换取 new-api 会话，进入用量页；
- 其余页面（API Key、模型列表、账户等）维持现状，用户从客户端账户页仅内嵌用量模块。

## 4. 核心流程

### 4.1 注册

1. 用户在首启引导卡片/登录面板点「注册」，客户端内嵌表单提交邮箱+密码（+可选邀请码）；
2. platform-bridge 调 `POST /v1/auth/register`；后端校验（邮箱格式、密码强度、重复、邀请码若启用）、argon2id 哈希、落库；
3. 后端同步调 new-api 管理 API 创建影子账号并记录映射（供给失败时用户仍可注册，影子账号由后续登录/注入时补偿供给，见 5.2）；
4. 注册成功即返回登录会话，客户端直接进入已登录态。注册不附送额度。

### 4.2 登录

沿用现有 `POST /v1/auth/login`；platform-bridge 登录成功后触发凭据注入（4.3）。若该用户影子账号缺失，登录响应携带 `zhishui: { ready: false }` 类标记，客户端展示「智水准备中」而非报错。

### 4.3 登录后凭据注入

1. 客户端调 `GET /v1/account/zhishui-credential`，后端确认影子账号就绪后向 new-api 签发智水 token，返回 `{ baseUrl, token, managed: true }`；
2. 客户端注入器将其写入模型设置（managed provider 条目 + 对应 api-key credential 引用）；
3. 若用户曾手动粘贴 Key（覆盖态），注入器跳过自动写入，智水卡片显示「已使用您自己的 Key」；
4. 登出时移除自动注入条目、恢复登出前的模型设置快照；手动覆盖条目不受影响。

### 4.4 余额与用量展示

1. launcher 账号行与账户页原生壳调 `GET /v1/account/summary`（余额、会员等级、权益摘要），后端聚合 new-api 用量 API 结果并缓存（短 TTL）；
2. 明细（消费图表、请求数、token 消耗）走 WebView 内嵌门户用量页，不在原生壳重复实现。

### 4.5 门户 ticket 嵌入

1. 用户在账户页点「用量明细」，客户端调 `POST /v1/account/portal-ticket` 拿一次性 ticket（短时效，绑定用户）；
2. WebView 打开门户用量页 URL，query 携带 ticket；
3. 门户前端检测 ticket → 调 `POST /v1/portal/auto-login`（ticket + 门户标识）→ 后端校验 ticket（一次性、未过期、归属该用户）→ 用影子账号会话代登录 new-api → 返回 new-api 会话凭据；
4. 门户前端以此建立正常会话，渲染用量页。ticket 用后即废。

### 4.6 兑换码

账户页 RedeemDialog 提交 → `POST /v1/account/redeem` → 后端校验码有效性（未用、未过期、适用当前用户），发放对应权益（额度/会员等级），记录核销审计。

## 5. 安全边界

### 5.1 凭据持有

- new-api 管理凭据（admin token）只存 workbench-backend，加密落库或环境注入，不进任何下发响应；
- 智水 token 仅下发给已登录用户本人，短时效，客户端存 credentials store；
- 门户 ticket 一次性、短时效（建议 ≤2 分钟）、绑定用户 ID，校验即作废。

### 5.2 供给失败处理

影子账号创建/绑定失败不阻塞注册与登录主流程；后端记录待供给状态，在每次凭据下发请求时幂等重试。用户侧表现为「智水准备中」，不出现错误弹窗。

### 5.3 客户端边界

- 浏览器 Client 不直接访问 workbench-backend 或 new-api（与现状一致，全部经 platform-bridge Host 转发）；
- WebView 门户嵌入只允许配置白名单域名（门户前端地址），不接受任意 URL。

## 6. 与现有代码映射

| 现有位置 | 角色 | 本设计中的变化 |
|---|---|---|
| `packages/thaumoctopus/platform-bridge/src/index.ts` | Host 侧会话与请求桥 | 新增 register/balance/usage/ticket/zhishuiCredential Remote；`controlPlaneUrl` 默认值不动（旧债暂缓） |
| `packages/thaumoctopus/workbench/src/client/AccountPanel.tsx` | 账户摘要卡（当前用 mock 数据） | 余额/用量改真实接口，接入账户页 |
| `packages/thaumoctopus/workbench/src/client/RegisterForm.tsx` | 注册表单 stub | 接 `POST /v1/auth/register`，成功即登录 |
| `packages/thaumoctopus/workbench/src/client/RedeemDialog.tsx` | 兑换码弹窗 stub | 接 `POST /v1/account/redeem` |
| `packages/thaumoctopus/workbench/src/client/control-plane.ts` | Client 侧类型化客户端 | 透传新增 Remote 方法 |
| `packages/thaumoctopus/brand/src/client/Launcher.tsx` | settings.launcher「更多」菜单 | 增加账号行（引导态/已登录态） |
| `packages/client/ui-settings-models/src/client/slot-contract.ts` | 模型设置扩展槽 | 智水卡片注册到 `settings.models.provider-card`（keyed） |
| workbench-backend（独立仓库） | 主账号服务 | 新增注册、账户聚合、ticket、凭据下发、兑换、new-api 对接模块 |

## 7. 改动清单（按侧汇总，任务粒度见 04-tasks.md）

- 后端：注册 API、new-api 管理对接模块（含加密凭据存储与影子账号供给）、账户摘要/用量聚合、portal ticket + auto-login、智水凭据下发、兑换码核销、users 权益字段与映射表迁移；
- 客户端：platform-bridge 新 Remote、注册表单接通、launcher 账号行、账户页重构（原生壳 + WebView）、智水卡片与注入器、登出恢复；
- 门户：ticket 自动登录入口。