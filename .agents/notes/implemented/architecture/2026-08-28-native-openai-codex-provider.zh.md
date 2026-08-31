# Agent Note：原生 OpenAI Codex provider

Status: implemented

[English](2026-08-28-native-openai-codex-provider.md) | 中文

## 问题

Codex（ChatGPT 订阅）路由只能通过 pi-ai 库触达：`dsh-llm-pi-ai` 把 harness 请求翻译成 pi-ai 的模型，pi-ai 拥有 ChatGPT OAuth 流程、`openai-codex-responses` 线上客户端、模型目录与令牌刷新。卸载 `@earendil-works/pi-ai`（或其适配器）会让 provider 完全消失，尽管 harness 自己的 seam 对它并不需要 pi-ai：授权 seam、凭据存储与登录界面都是 provider 中立的。harness 需要让 provider 归自己所有，pi-ai 至多是其它路由的相邻库。

## 决策

发布原生适配器——`@deepseek-ai/dsh-llm-openai-codex`——拥有整个 ChatGPT 订阅路径：

- **OAuth**：设备码流程（`https://auth.openai.com/api/accounts/deviceauth/usercode` → 轮询 `/token` → 在 `/oauth/token` 交换与刷新，client id `app_EMoamEEZ73f0CkXaXp7hrann`）由本包实现并通过授权 seam 呈现，既有的浏览器登录即可驱动。
- **凭据**：grant 以 `llm-openai-codex/openai-codex` 存入 harness 凭据存储；请求用访问令牌鉴权，刷新在 `credentials.modifyRecord` 内进行，使轮换在文档锁下原子化。`chatgpt-account-id` 所需的账户 id 从令牌的 JWT claim 解码。
- **Wire**：SSE `POST {base}/codex/responses`，使用 Responses-API 消息词汇、reasoning effort 映射、工具、图片、源自会话 id 的 prompt-cache 键，以及 codex 事件词汇（`response.done` 是 `response.completed` 的别名），直接翻译成 harness `StreamChunk` 值。
- **Catalog**：从 MIT 许可的 pi-ai 数据文件 vendored 的七个 Codex 模型，并附归属说明。

协议形态对照 MIT 许可的 pi-ai codex 实现验证，作为参考而非运行时依赖。

**与 pi-ai 共存。** LLM 注册表对每条路由只允许一个适配器（与一个 configurable-provider 声明），因此 `dsh-llm-pi-ai` 新增 `withheldProviders` 配置：被撤回的 id 会离开它的目录、已注册路由与登录 flow。可选 `dsh-llm-pi-ai-oauth` bundle 在一个 patch 中挂载原生适配器、登录栈与撤回配置，因此 pi-ai 继续服务其它路由，而 `openai-codex` 端到端归 harness 所有。

## 备选方案

- **保留 pi-ai 作为 provider，只建设界面。** 这正是第一轮登录所发布的，也是要被移除的耦合：wire 客户端、OAuth、目录与刷新都在 pi-ai 的 dist 里，provider 随库而亡。
- **通用 OpenAI 兼容适配器。** codex 后端是带 ChatGPT 鉴权的 Responses API；通用适配器要么重新推导同一套代码，要么重复 OAuth，而目录/兼容怪癖（grammar 工具、prompt-cache 键、加密 reasoning）仍然是 codex 特有的。
- **注册表级路由接管。** 让注册表本身替换已声明的 provider，会为一次路由迁移改变全局注册语义；按适配器的撤回让改动保持局部与可逆。

## 后果

- 新包 `dsh-llm-openai-codex`（适配器、OAuth、wire、目录、grant 存储）注册进 host aggregate；bundle 现在携带它以及 pi-ai 行的撤回复述。
- 浏览器登录界面为 `llm-openai-codex` settings 命名空间增加了第二个 keyed 注册。
- 登录仅限 ChatGPT Plus/Pro；已存 grant 迁往原生记录作用域（切换时一次性重新登录）。路由 id 保持 `openai-codex`，settings 与已存会话不变。
- pi-ai 对其目录的其它路由保持完整可用；`withheldProviders` 是可选加入。

## 测试

适配器套件用脚本化 fixture 驱动 OAuth 流程与 wire 翻译：带 mock 端点的设备码启动/轮询/刷新、凭据 seam 下的 grant 轮换与拒绝、SSE 事件翻译（文本、reasoning、工具调用、终点状态、usage 记账）、请求序列化（instructions、input 项、工具、图片、缓存键）与凭据门（`MISSING_CREDENTIAL`/`INVALID_CREDENTIAL`）。pi-ai 套件覆盖目录、路由与 flow 上的撤回；组成 spec 挂载插件并断言路由、目录项与登录 flow 一起注册。真实 API 验证以密钥为门槛：记录/回放 harness 回放无密钥 fixture，真实订阅针对 auth.openai.com 演练设备流程。