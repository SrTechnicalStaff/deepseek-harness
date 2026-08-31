---
description: "授权 seam 的 Host Remote 属主：flow 列表、尝试启动/取消，以及浏览器登录对话。"
kind: "package-reference"
---
# @deepseek-ai/dsh-api-authorization-controller

[English](README.md) | 中文

## Summary

`dsh-api-authorization-controller` 把授权 seam 以生成的 `authorization` Remote 命名空间暴露给浏览器。配置界面列出并描述已注册的 flow，为每个凭据键启动一次尝试，应答其询问，撤销它，并本地签出已存凭据。运行中尝试的浏览器半边以转发事件的形式传递：通知走 `authorization/notice`，询问走 `authorization/prompt`，终点是 seam 自己的 `authorization/settled`。控制器持有待答询问表——一个询问恰好等待一个页面的答案，且结算后的尝试不会留下任何询问。

## Use this package

把它挂载进同时挂载授权 seam（`@deepseek-ai/dsh-authorization`）的组成，浏览器界面即可驱动登录：

```yaml
- name: '@deepseek-ai/dsh-authorization'
- name: '@deepseek-ai/dsh-api-authorization-controller'
```

seam 缺席时命名空间保持注册，并以可操作的配置错误应答。它没有配置字段。

### Remote 方法

| 方法 | 含义 |
|---|---|
| `list()` | 每个已注册的 flow，供界面决定哪些提供方行可以登录 |
| `describe(key)` | 某个 `<scope>/<id>` 凭据记录的 flow（若有） |
| `status(key)` | 某条路由的联接：flow、已存记录存在性与进行中状态 |
| `begin(key, method, attemptId)` | 启动一次尝试并立即返回；终点落在 `authorization/settled` 上 |
| `cancel(key)` | 撤销进行中的尝试 |
| `respond(key, promptId, answer)` | 提交页面答案，或传 `null` 表示拒绝 |
| `signOut(key)` | 本地删除已存凭据记录 |

### 对话如何传递

`begin` 接受页面铸造的 `attemptId`。每个尝试中事件都回显它，因此只有发起尝试的页面渲染它；`authorization/settled` 保持广播——第二个标签页也能得知尝试结束。`respond` 只到达该键的存活询问；过期答案（询问已被应答、撤销或清空）是无操作。

### 失败与恢复

稳定的 `TypertRemoteFailure` 错误码：`bad-request`、`no-flow`、`unknown-method`、`already-in-flight` 与 `internal`。结算后的尝试的待答询问会结算为拒绝，让 flow 结束。包的 invariant 伴生钉住「已结算的键不留下待答询问表」的关系。

## Dev Note

无。

## Model Experience

无：该命名空间不注册 prompt、工具或会话事件；授权 seam 的 flow 与渲染它们的界面拥有任何人类可见文本。

#### KV Cache effect

无直接影响；登录是 Host 与浏览器状态。

## Known Limitations and Deferred Work

- 每个键同时只能有一次尝试，由 seam 强制；对忙碌键再次 `begin` 会以 `already-in-flight` 失败。
- 秘密单向传递：询问答案经 `respond` 进入 Host，任何读路径都不会返回它。
- 尝试是进程内的：登录中途重载页面即放弃，尝试结算时待答询问结算为拒绝。
- 签出只删除本地记录，不通知签发方；不声明服务端撤销。

