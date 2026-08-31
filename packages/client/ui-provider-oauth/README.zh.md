---
description: "Provider 卡片登录界面：在 Models 页面上启动授权尝试并渲染其通知与询问。"
kind: "package-reference"
---
# @deepseek-ai/dsh-client-ui-provider-oauth

[English](README.md) | 中文

## Summary

`dsh-client-ui-provider-oauth` 把登录控件放到 Models 页面的 provider 卡片上。它以 `llm-pi-ai` settings 命名空间为键注册 `settings.models.provider-card` 槽位的唯一 occupant，因此每张 pi-ai 卡片——已发布 catalog 路由、已采纳的目录行或手写路由——都显示该控件，而没有注册任何授权 flow 的路由什么都不渲染。卡片启动尝试、渲染 flow 的通知与询问（打开此页链接与验证码、键入或秘密答案、账户选择器）、转发答案或拒绝、撤销尝试，并报告已存凭据状态，因此已登录的 provider 显示「已登录」与退出按钮。

## Use this package

把它挂载进提供 `authorization` Remote 命名空间的浏览器组成（`@deepseek-ai/dsh-llm-pi-ai-oauth` profile bundle 正好组装这一切）。它没有配置字段。

### 你得到什么

- 每张有已注册授权 flow 的 pi-ai provider 卡片上出现**登录**按钮（flow 提供多种方式时是方法选择器）。
- 进行中面板显示进度、本标签页自己尝试的通知与当前询问，带**发送**、**忽略**与**取消**。
- 一旦存在已存凭据记录，显示**已登录**徽标与**退出登录**。
- 线上调用失败（键忙碌、签出被拒、畸形询问）时内联显示失败文本。

### 它如何保持诚实

只有本标签页自己的尝试会渲染：卡片每次 `begin` 铸造一个 `attemptId`，id 不匹配的转发通知与询问被忽略。结算清除尝试并重新拉取卡片的已存记录状态。签出只在本地删除记录，不通知签发方。

## Dev Note

无。

## Model Experience

无：该界面渲染浏览器状态并主持授权对话的人类一侧；flow 的询问是唯一与模型可见相近的文本，且来自提供方插件。

#### KV Cache effect

无直接影响；对话是浏览器与 Host 状态。

## Known Limitations and Deferred Work

- 每条路由同时一张卡片：对忙碌键的第二次尝试把线上失败显示为文本，而不是加入该 flow。
- 尝试是进程内的：登录中途重载页面即放弃；Host 在尝试结算时把待答询问结算为拒绝。
- 卡片只渲染最新询问；排队多个询问的 flow 会在每个询问被应答后逐个显示。
- 签出只在本地遗忘记录，不做服务端撤销。

