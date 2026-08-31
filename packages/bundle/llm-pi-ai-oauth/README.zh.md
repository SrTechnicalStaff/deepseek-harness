---
description: "可选 dsh profile bundle：原生 OpenAI Codex 适配器、授权 seam 与 Models 页面登录界面——codex 路由从 pi-ai 撤回。"
kind: "package-reference"
---
# @deepseek-ai/dsh-llm-pi-ai-oauth

[English](README.md) | 中文

## Summary

`dsh-llm-pi-ai-oauth` 是本 harness 中 Codex（订阅）的可选 profile bundle。它挂载 harness 自有的 OpenAI Codex 适配器（`@deepseek-ai/dsh-llm-openai-codex`）、授权 seam（`@deepseek-ai/dsh-authorization`）、其 Remote 控制器（`@deepseek-ai/dsh-api-authorization-controller`）与 Models 页面登录控件（`@deepseek-ai/dsh-client-ui-provider-oauth`），并把 `openai-codex` 从 pi-ai 适配器撤回，二者不会争夺路由。未安装时，基础 `web` profile 保持不变。

## Use this package

把 bundle 安装进 base 支撑的 profile，然后重启：

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-llm-pi-ai-oauth
dsh --profile <name>
```

重启后，**设置 → 模型 → 添加 provider → OpenAI Codex** 会呈现该 provider；其卡片提供**登录**，运行 ChatGPT 设备码登录（打开验证页、输入验证码、批准）。已存 grant 在 ChatGPT 刷新有效期内为路由鉴权——请求路径中没有任何 pi-ai 依赖，因此即使从安装中移除 pi-ai，Codex provider 依然可用。

移除包会在下次 profile 启动时撤回这些行与撤回配置：

```sh
dsh plugin --profile <name> remove @deepseek-ai/dsh-llm-pi-ai-oauth
```

## Dev Note

无。

## Model Experience

无：该 bundle 只是一个组成 patch 层。

#### KV Cache effect

无直接影响。

## Known Limitations and Deferred Work

- bundle 只为 Codex 增加路由与界面；其它 pi-ai provider 在获得自己的原生适配器之前仍留在 pi-ai。
- 挂载 pi-ai 的部署在撤回生效时不得在 `llm-pi-ai.providers` 下配置 `openai-codex`——该路由属于原生适配器。
- 登录仅限浏览器；headless 与 ACP profile 不会从这个 bundle 受益。

