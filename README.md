# dsh-followup（追问）

DSH Web 插件：在对话里选中文本 → 右键「追问」→ 在右侧栏的追问面板里提问。追问会带上**当前会话的上下文**，但**不新建会话、不写主会话日志**；面板支持**嵌套追问**、**每线程独立选择模型与推理强度**，以及历史线程树。

## 功能

- 对话区选中文本后，在选区上右键出现「追问 + 复制」小浮层（替换该手势下的浏览器原生文字菜单）。
- 右侧栏「追问」页签：单面板 + 面板内历史线程列表（可折叠、树形缩进、悬停显示引用）。
- 每个追问线程独立选择模型与推理强度（推理强度选项来自模型能力目录；不支持的模型显示「不支持」）。
- 流式回答（NDJSON 逐行推送）、停止、错误重试。
- 嵌套追问：在面板里的回答中选中文字 → 右键「追问」→ 创建子线程；子线程继承父线程的模型选择，并自动带上祖先线程的问答作为上下文。
- 每条助手回答下方标注使用的「模型 · 推理强度」。

## 语义（重要）

- 追问面板的模型调用不写入主会话的 session event log；**主会话的后续轮次看不到追问内容**（这是已确认的可接受行为）。
- 追问能看到：主会话当前的可见文本上下文（经 `sessionQuery.readSurface`，含压缩后的有效消息面）+ 祖先追问线程 + 当前线程历史 + 引用的选中文本。
- 线程保存在浏览器 `localStorage`（键前缀 `dsh-followup.v1.`，按会话 id 隔离），所以**换浏览器/清除站点数据会丢失**；不会上传到主会话存储。
- 主会话上下文在每次提问时从 host 实时读取，因此追问能跟上主会话的最新进展。

## 安装

在工作区目录执行（需审批）：

```
plugin_manager action=install_bundle target="C:\Users\fm\Documents\deepseek-harness\default-workspace\dsh-followup"
```

安装后 `plugin_manager action=list_plugins` 查看 `dsh-followup` 的 `application` 状态；若 DSH 提示替换后需要重启，请重启 DSH。Web 端刷新页面后生效。

## 包结构

| 文件 | 作用 |
| --- | --- |
| `package.json` | 插件元数据：`dsh.bundle.patch`、`dsh.client`（web 端、依赖的 UI 插件包）、`exports`（`./client`、`./locale/*.json`、`./icon`） |
| `cordis.patch.yml` | bundle patch：插入 `dsh-followup` 插件行 |
| `index.js` | Host 半区（纯 ESM）：`/followup/api/catalog`、`/followup/api/ask`；信任围栏；模型目录；用 `ctx.llm.stream` 直连 LLM 流式输出 |
| `client.js` | Client 半区（手写 loader 模块，无构建）：选区右键入口 `followup`、原生文字浮层「追问/复制」、右侧栏页签 `followup`、面板 UI 与线程存储 |
| `locale/zh.json`、`locale/en.json` | 插件标题与描述 |
| `icon.svg` | 插件图标 |
| `USAGE.md` | 使用说明（给使用者） |

## Host API

两个路由都只接受 `POST`，需要 DSH 侧 `webServer` 的信任校验（loopback / trustedHosts / Origin 同源等），并返回统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message } }`（`/ask` 读流前失败才会返回 JSON 错误）。

- `POST /followup/api/catalog`：返回 `{ default, routableProviders, groups: [{ id, name, models: [{ id, name, reasoning?: { efforts: [{ id, name, description? }], defaultEffort? }, ... }] }], failures }`。
- `POST /followup/api/ask`：请求 `{ sessionId, quote, question, model: { provider, model, reasoningEffort? }, history, ancestorThreads, locale }`；`200` 时响应 `Content-Type: application/x-ndjson`，事件行为 `{"type":"delta","text":"..."}` / `{"type":"done","reason":"..."}` / `{"type":"aborted"}` / `{"type":"error","message":"..."}`。客户端断开或请求中止会 abort 上游 LLM 流。

## 已知限制

- 选区必须完整落在**同一条消息**内（跨消息选区会回退到浏览器原生右键菜单）。
- 只有右键点在当前选区矩形内才会被识别为选区手势（与 DSH 原生文字交互手势一致；键盘触发的 (0,0) 坐标除外）。
- 主会话若处于流式生成中，选区交互由 DSH 聊天层的原生手势规则决定（不提供跨流式选区）。
- 线程历史存在 localStorage，容量约 5MB；超过 80 个线程会从最旧的删除。
- 首次进入某个追问面板时，左侧会话的上下文与模型列表是异步读取的。

## 开发与排查

- 浏览器控制台日志前缀：`[dsh-followup]`。
- 语法检查（PATH 无 node 时）：

```
$env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE --check .\client.js
$env:ELECTRON_RUN_AS_NODE='1'; & $env:DSH_NODE_EXECUTABLE --check .\index.js
```

- Host 侧路由校验失败时返回 401/403（非信任请求）；LLM 参数错误返回 400 的 JSON 信封。

## 许可

MIT
