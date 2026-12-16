# DeepSeek 账号体系包清单

二开改造的查阅依据。清单以当前仓库 master 为准；挂载行号指向对应 bundle 的 `cordis.patch.yml`，上游调整后需重新核对。

## 结论速览

- 「DeepSeek 账号」专属的实现是 **6 个包**，分 Host 服务、模型路由、客户端 UI 三层。
- 通用授权框架（`dsh-authorization`）与凭据存储不是账号专属，账号只是它们的消费者。
- 另有 **3 个「连接器账号」包**，管的是第三方 CLI / MCP 的 OAuth 账号，与 DeepSeek 登录无关，不要一起关。

## 一、DeepSeek 账号核心

| 包名 | 路径 | 层面 | 职责 | 挂载点 | 处置 |
| --- | --- | --- | --- | --- | --- |
| `@deepseek-ai/dsh-deepseek-account` | `packages/account/deepseek-account` | Host 服务 | 浏览器登录授权、凭据存储、Profile/余额/通知、Platform 会话、按请求发放账号凭据 | `bundle/base` L120-123 | 关闭（自建时替换服务） |
| `@deepseek-ai/dsh-deepseek-auth` | `packages/account/deepseek-auth` | Host 鉴权 | 在「API Key」与「账号登录」两种凭据之间为一次请求择一 | `bundle/base` | **保留**：关闭后 API Key 模型与联网搜索不会启动 |
| `@deepseek-ai/dsh-llm-deepseek-account` | `packages/llm/llm-deepseek-account` | Host 模型路由 | 按账号额度计费的 provider 路由（`deepseek-account`） | `bundle/base` L576-577 | 关闭：只 inject `llm` + `deepseekAuth`，账号服务缺失时仍会注册一条永远取不到凭据的路由 |
| `@deepseek-ai/dsh-deepseek-chat-import` | `packages/account/deepseek-chat-import` | Host + Client | 从账号导入聊天记录（导出请求 + 导入 UI） | `bundle/web-app` L562-565 | 关闭 |
| `@deepseek-ai/dsh-client-ui-settings-account` | `packages/client/ui-settings-account` | Client（另有 Host 配置面） | 侧栏菜单、账号设置页、登录弹窗、`settings.launcher` 槽声明、`contactFormUrl` 注入、引导步骤配置 | `bundle/web-app` L158-159 | 关闭，但必须自建侧栏菜单 |
| `@deepseek-ai/dsh-client-ui-account-notifications` | `packages/client/ui-account-notifications` | Client | 账号运营通知（注册进 `settings.launcher.notifications`） | `bundle/web-app` L161-162 | 关闭（其注册的槽由上面那个包声明，留下会变孤儿） |

## 二、通用框架与依赖（不要关）

| 包名 | 路径 | 说明 |
| --- | --- | --- |
| `@deepseek-ai/dsh-authorization` | `packages/credentials/authorization` | 通用浏览器授权流程框架；账号只是注册了其中一个 flow（`bundle/base` L117-118） |
| `@deepseek-ai/dsh-credentials-local` | `packages/credentials/credentials-local` | 凭据存储。账号 token 落在其中；自建账号体系也应当复用它，不要另写存储 |

## 三、连接器账号（不要关）

| 包名 | 路径 | 挂载点 | 职责 |
| --- | --- | --- | --- |
| `@deepseek-ai/dsh-cli-account` | `packages/connector/cli-account` | `bundle/base` L253-254 | 第三方 CLI 的账号：向模型给出 CLI 路径、串行执行账号操作、在插件页展示 |
| `@deepseek-ai/dsh-mcp-account` | `packages/mcp/mcp-account` | `bundle/web-app` L177-178 | MCP 连接器的 OAuth 服务注册表，经 MCP manager 授权 |
| `@deepseek-ai/dsh-client-ui-connector-account` | `packages/client/ui-connector-account` | `bundle/web-app` L409-410 | 插件页的连接器账号区块、标题标签、激活提示与通知 |

这三个属于「插件生态里的第三方账号」，与用户是否登录 DeepSeek 无关。关掉会削弱 MCP / CLI 插件的授权能力。

## 四、客户端间接触点（不单独成包，但会残留）

- **模型设置里的账号卡与引导**：`packages/client/ui-settings-models`，消费 `settings.models.sign-in` 槽；官方账号 UI 不注册后该槽留空。
- **对话失败文案**：出现「请先登录 DeepSeek」的提示位于 ui-chat 语言包。
- **额度与会话过期提示**：`ui-settings-account` 内的 notices 与 `watchExpiry` 流。
- **桌面壳**：`apps/desktop/src/account-backend.ts`（平台链接白名单校验）、`DesktopPlatformView`（内嵌 `platform.deepseek.com` 页面）。
- **引导弹窗**：桌面壳账号/充值欢迎窗与浏览器端首启弹窗，已由 profile patch 的 `step` / `completion` 关闭。

## 五、建议的 profile patch

```yaml
- id: deepseek-account
  disabled: true
- id: llm-deepseek-account
  disabled: true
- id: ui-settings-account
  disabled: true
- id: ui-account-notifications
  disabled: true
- id: deepseek-chat-import
  disabled: true
```

保留：`deepseek-auth`、`authorization`、`credentials-local`、`cli-account`、`mcp-account`、`ui-connector-account`。

## 六、自建替代时的注意事项

1. **侧栏菜单要自己接**：`settings.launcher` 槽由 `ui-settings-account` 自己声明（`packages/client/ui-settings-account/src/client/index.ts` L324），禁用该插件等于槽位消失，不是只丢菜单项。
2. **意见反馈配置会失效**：`contactFormUrl` 配在被禁用的插件上，需迁移到自建菜单或设置页。
3. **服务名策略**：自建服务建议命名 `thaumAccount`，不要复用 `deepseekAccount`。只有确实要复用官方 `deepseek-account` 模型路由时，才需要实现同名兼容面。
4. **复制要留痕**：照抄官方包时记录 upstream commit 与改动清单（参照 `vendor/` 的 pin + sync 思路），否则半年后无法判断差异。
5. **依赖约束**：复制出的包不得声明 `workspace:*` 指向仅存在于本仓库的包，独立 profile 环境会解析失败。
6. **纳入版本门禁**：自建包同样要进 `engines.thaumoctopus` / `engines.dsh` 双字段兼容校验。
7. **复制优先级**：配置能解决的不复制 → 只改 UI 的复制 UI 层 → 只改服务的写最小实现，不要整包照抄。
