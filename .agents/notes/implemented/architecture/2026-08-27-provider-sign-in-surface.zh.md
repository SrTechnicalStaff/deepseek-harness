# Agent Note：Provider 登录界面

Status: implemented

[English](2026-08-27-provider-sign-in-surface.md) | 中文

## 问题

授权 seam（[凭据记录与授权流程](2026-08-13-credential-records-and-authorization-flows.zh.md)）为每个已安装的 pi-ai 提供方都注册了 flow——`openai-codex` 只提供 ChatGPT 订阅登录——但任何随附组成都没有渲染它们的界面。seam 的交互必须到达「发起请求的那个页面」，而 [Models 页面扩展槽位](2026-08-26-models-page-extension-slots.zh.md)的决策把它留给了第一个消费者，且不进入产品默认组成。要配置 Codex（订阅）或 GitHub Copilot 的用户只能在进程内调用这些 flow。

## 决策

把界面作为一个**仓库内可选 profile bundle** 发布——`@deepseek-ai/dsh-llm-pi-ai-oauth`——它只插入三行：授权 seam、一个新的 Remote 控制器，以及一个以 `llm-pi-ai` 为键占据 `settings.models.provider-card` 槽位的客户端插件。基础 web profile 保持默认组成不含对 ToS 敏感的登录界面，正如槽位笔记的意图；bundle 让界面只需 `dsh plugin --profile <name> add` 一步。

**线上契约是三个转发事件加一对 Remote 方法。** 页面铸造一个 `attemptId` 并调用 `authorization.begin(key, method, attemptId)`，该调用立即返回；尝试在后台运行。通知以 `authorization/notice` 事件、询问以 `authorization/prompt` 事件转发，两者都回显 attempt id，因此只有发起页面渲染它们；而 seam 自己的 `authorization/settled` 仍保持广播——第二个标签页也能得知尝试结束。页面通过 `authorization.respond(key, promptId, answer | null)` 应答（null 表示拒绝）。`authorization/cancel` 撤销、`authorization/status` 联接 flow、已存记录与进行中状态，`authorization/signOut` 在本地删除记录。

**控制器拥有待答询问表。** `dsh-api-authorization-controller` 在 seam 之上注册 `authorization` 命名空间，为每次尝试提供交互，并让每个键只保留一个待答询问，直到 `respond` 结算它或尝试结算——结算分发会同步清空该表，这正是它的 invariant 伴生所钉住的关系，也是询问永远不会比键活得久的原因。seam 只在该分发之后才释放键，因此控制器的 in-flight 门（`entry.inFlight`）已蕴含注册表这半边；注册表检查只是防御性保留。

**交互留在 seam 侧，而不是浏览器。** 控制器把 seam 的中立通知与询问改写为 JSON 事件；`AuthorizationPrompt.signal` 绝不跨线，因为撤销归主机所有。`respond` 只到达存活的询问；过期答案是无操作。

## 备选方案

- **像 `approval/request` 一样把 `authorization/prompt` 作为 waterfall 转发。** 否决：carrier 的转发 waterfall 是 Agent 作用域的，而授权询问没有 agent——它属于发起它的页面。
- **用一次 Remote 调用流式化尝试。** 拉/推事件契约复用既有转发事件机制及其按 Client 的流队列，无需新的 stream 类型。
- **复用 `user-questions` 来询问。** 被最初的 seam 决策否决：那个 seam 校验 agent 调用者且只有一个环境 UI 提供方；授权询问没有 agent，必须到达配置页面。
- **按路由 id 而不是命名空间给客户端 occupant 分键。** keyed cell 按 settings 命名空间分发；pi-ai 家族共用一个键，没有 flow 的路由什么都不渲染。

## 后果

- 新包：`dsh-api-authorization-controller`（Host Remote 命名空间，经由 Typert 生成的 `/remote` contribution 接入）、`dsh-client-ui-provider-oauth`（provider 卡片 occupant）与 `dsh-llm-pi-ai-oauth`（bundle）。`dsh-api-remotes` 选中该命名空间并转发两个尝试中事件；`dsh-authorization` 为 `authorization/notice` 与 `authorization/prompt` 增加 client safe 的类型化事件声明。
- 默认组成没有变化：三行只存在于可选 bundle，因此组装输出快照与 golden 不受影响。
- 槽位笔记的第一个消费者现在在仓库内：occupant 以 `llm-pi-ai` 为键注册 `settings.models.provider-card`，并在座位所属 section 卸载时自动移除。
- 每次尝试一个键、每次只显示一个询问；签出在本地删除记录而不做服务端撤销；尝试保持进程内（重载页面即放弃，主机在尝试结算时把待答询问结算为拒绝）。

## 测试

Host spec 通过真实 seam 与提交型 flow 驱动控制器：通知与询问事件回显 attempt id，`respond` 应答或拒绝，cancel 与 settle 清空待答表，畸形键与忙键以稳定错误码失败，快速失败校验在任何尝试派生前拒绝。注册表与询问单元测试钉住两条结算路径。bundle 安装门与完整 GUI 套件覆盖组成：`test:gui` 加回放模式 `test:web` 让 Models 页面在有无占用槽位两种情况下都保持绿色。客户端组件 spec 以脚本化 wire 渲染控件：dormant、登录中、询问、失败与已登录状态，包括方法选择器。