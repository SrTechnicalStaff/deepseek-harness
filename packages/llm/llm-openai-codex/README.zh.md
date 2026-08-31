---
description: "原生 OpenAI Codex 适配器：harness 自有的 ChatGPT OAuth 与 chatgpt.com 线上客户端，服务 `openai-codex` provider 路由。"
kind: "package-reference"
---
# @deepseek-ai/dsh-llm-openai-codex

[English](README.md) | 中文

## Summary

`dsh-llm-openai-codex` 是 `ctx.llm` 上 `openai-codex` 路由的 harness 自有 OpenAI Codex provider。它自行实现 ChatGPT 订阅路径——针对 `auth.openai.com` 的设备码 OAuth 流程、针对 `chatgpt.com/backend-api/codex/responses` 的 Responses 协议 SSE 客户端，以及模型目录——请求路径中没有任何第三方 provider 库。登录通过 harness 凭据 seam 提交 OAuth grant，请求用已存访问令牌鉴权（在 seam 的文档锁下轮换），与其它 provider 相同的授权界面驱动登录。挂载本适配器时，pi-ai 适配器会撤回该路由，两者不会冲突。

## Use this package

把它挂载进 base 支撑的组成，可带可选的 `llm-openai-codex:` settings 小节：

```yaml
- name: '@deepseek-ai/dsh-llm-openai-codex'
```

路由在存入 ChatGPT grant 之前保持休眠：通过 Models 页面 provider 卡片（安装登录界面后）或通过授权 seam 以 headless 方式登录。凭据必须包含 ChatGPT Plus/Pro 订阅——此 provider 没有 API 密钥路径。

### 原生组成部分

- **OAuth**：设备码流程（`app_EMoamEEZ73f0CkXaXp7hrann`，RFC 8628 轮询与 `slow_down` 退避）、令牌交换与刷新——grant 存储在 `llm-openai-codex/openai-codex`。
- **Wire**：SSE `POST {base}/codex/responses`，使用 Responses-API 消息词汇、reasoning effort 映射、工具调用、图片（base64 `input_image`）与来自 harness 会话 id 的 prompt-cache 键。
- **Catalog**：七个 Codex 模型（gpt-5.3-codex-spark 至 gpt-5.6-*），从 MIT 许可的上游目录 vendored。

### 配置

| 字段 | 默认 | 含义 |
|---|---|---|
| `retryPolicy` | normal | 由 `dsh-llm-retry` 执行的 provider 所拥有的重试策略 |
| `defaultContextWindow` | 272,000 | 目录未描述的模型的上下文容量 |
| `defaultMaxTokens` | 128,000 | 目录未描述的模型的输出能力 |

生成的[配置目录](../../../docs/config-catalog.zh.md)是每个接受字段的权威来源。

### 与 pi-ai 共存

两个适配器可以同时挂载：pi-ai 适配器接受 `withheldProviders: [openai-codex]`，它会把该路由从自己的目录、已注册路由与登录 flow 中移除。`dsh-llm-pi-ai-oauth` bundle 发布这一组合。

## Dev Note

Wire 与 OAuth 形态已对照 MIT 许可的 @earendil-works/pi-ai codex 实现验证，本包替换而非导入它。

## Model Experience

### Model request

#### What the model sees

适配器从 harness 消息词汇组装请求并流式返回原始 chunk；模型看到的对话与任何其它 provider 相同，系统提示放在 `instructions` 中。

#### Token effect

请求令牌是 provider 自己的消息计数；适配器报告后端 usage 令牌，不增加自己的计数。

#### KV Cache effect

每个会话 id 映射到一个 ChatGPT prompt-cache 键（≤ 64 字符），因此会话内的重复轮次会自动复用 provider 侧缓存。

## Known Limitations and Deferred Work

- 仅实现 SSE 传输，通过 prompt-cache 键做无 `previous_response` 的延续；codex 后端还提供的 websocket 传输未实现。
- 不重放历史中的 reasoning 块（后端期望 harness 不保留的加密 reasoning 载荷）。
- 登录需要 ChatGPT Plus/Pro 订阅；此路由没有 API 密钥回退。
- 目录根据上游数据手工维护；模型增补是手工更新。
- 进行中的请求保持它启动时的连接事实；服务端吊销的 grant 会在下一次请求以 `AUTH` 失败，直到重新登录。

