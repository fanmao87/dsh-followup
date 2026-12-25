# dsh-followup（追问）

DSH Web 插件：在对话里或在**侧边栏文件预览**里用**左键选中文本**，松开后出现「侧边栏追问」「浮窗追问」按钮；可任选在右侧栏面板或浮窗里提问。追问会带上**当前会话的上下文**，但**不新建会话、不写主会话日志**。支持**嵌套追问**、**可拖拽缩放的浮窗**、**每线程独立选择模型与推理强度**、**Markdown 回答渲染**，以及历史线程树。

## 功能

- **主聊天（左键选区）**：用左键拖选或键盘选中文本，原生「引用文本」按钮出现时，其右侧并列显示「侧边栏追问」「浮窗追问」两个按钮（不改写选区交互，也不改右键菜单）。点「侧边栏追问」会通过右侧栏服务在对应会话里展开并聚焦「追问」页签，面板已有的页签会直接收到新的追问参数并新建线程；点「浮窗追问」会为新的追问线程直接打开一个浮窗。两种方式下光标都会自动进入该线程的输入框，且主聊天选区**不会自动弹出浮窗**——浮窗只由「浮窗追问」或手动拖出页签创建。
- **侧边栏文件预览选区**：在右侧栏打开 Markdown、代码或纯文本文件预览时，用左键拖选其中一段文字并松开，选区下方会出现「侧边栏追问」「浮窗追问」两个按钮，行为与主聊天相同（侧栏页签或浮窗、带上当前会话上下文）。同时支持 DSH 自带的文档预览和 `dsh-better-sidebar` 的「文件」面板（含 Markdown 预览及 CodeMirror 文本）。选区必须完全位于同一文件预览的正文内；预览标题栏、按钮、输入框以及插件自身界面不会触发。聊天里有原生「引用文本」按钮时仍使用原有的并排按钮；其他文件类型只要以可选中的文本 DOM 呈现也同样适用。
- **右侧栏「追问」页签**：单面板 + 面板内历史线程列表（可折叠、树形缩进、悬停显示引用）。
- **直接提问**：面板顶部提供 **「直接提问」** 按钮；没有选中文本也可以新建一个不带引用的线程，空面板的欢迎页同样可以直接开始。
- **图片追问**：输入框左侧的 **「图片」** 按钮可选择图片，也可以直接粘贴（Ctrl+V）或把图片拖进输入框；发送前显示缩略图并可移除。图片大小、数量、格式限制来自 DSH `attachments` 服务；当前模型 `inputModalities` 不支持 `image` 时会阻止发送并提示。已发送的图片通过 `/followup/api/image` 读取显示，保存在 DSH 附件存储中，线程里只保留引用。
- **模型与推理强度**：位于输入框**下方**；每个追问线程独立选择模型与推理强度（选项来自模型能力目录，不支持的模型显示「不支持」）；新线程默认推理强度为 **low**（模型支持时）。
- **空输入默认解释**：带引用文字的追问线程里，如果输入框为空（或只有空白），直接按 `Enter` 或点发送，会默认发送「请解释这段文字。」并请模型解释所选内容；输入框提示会随引用状态变化。自己输入了问题就照常发送输入内容；没有引用文字的直接提问需要输入内容；只发图片时仍使用原来的图片默认提示。
- **流式回答**（NDJSON 逐行推送）、停止、错误重试；回答使用 DSH 内置 Markdown 渲染器显示（标题、列表、代码块、表格等；代码块带复制按钮，流式时稳定缓存）。
- **回答额度与空输出提示**：推理过程与正文共用输出上限；追问默认申请最高 16384 token，并按模型默认上限、上下文窗口自动收缩。若推理耗尽额度或模型没有返回正文，会明确提示原因并提供「重试」，不再只显示「（没有文本输出）」；部分正文后被截断也会保留正文并标出截断。
- **引用折叠**：线程顶部默认只显示「引用」和一行被引用的文本预览；点右侧的小按钮「展开」可查看完整引用（含公式、换行），点「收起」恢复折叠。展开/收起按钮固定在右侧同一位置，可以连续来回点击；每个线程切换时默认折叠。
- **消息布局**：用户提问靠右显示并带明显的圆角消息框（图片也包含在框内），助手回答靠左显示。
- **阅读位置**：流式回答超过可视高度后**不会自动追着底部滚动**；发送问题（或打开线程）后会把最新的提问定位在消息区顶部，回答在下方继续增长。手动滚动、滚轮或按键后即解除自动定位。
- **键盘滚动**：消息区获得焦点后，`↑` / `↓` 每次滚动约 52px，`PageUp` / `PageDown` 翻页；输入框为空且未选中文字时 `↑` / `↓` 也可滚动消息区，正在输入时保持正常光标移动。侧边栏面板与浮窗都支持。
- **界面缩放**：在侧边栏「追问」面板、DSH 原生「追问」浮窗或插件自带浮窗内按住 `Ctrl`（macOS 也可用 `Cmd`）滚动鼠标滚轮，可按 10% 的档位缩小或放大整个追问界面（60%–150%）；不会改变 DSH 页面本身的缩放。侧边栏与原生拖出的浮窗共用一套缩放比例，插件自带浮窗各自独立记住缩放比例，刷新后保留。
- **嵌套追问**：在面板或浮窗的某条回答里用左键选中文字，松开后出现「追问 / 浮窗追问 / 复制」小工具条：
  - 「追问」→ 在当前面板或浮窗中切到新建的子线程；
  - 「浮窗追问」→ 为子线程新开一个浮窗；
  - 「复制」→ 复制选中文字。
- **浮窗**：可拖动标题栏移动到 DSH 窗口的任意边缘，包括最上端的标题栏/菜单区域以及最下端、最左和最右边缘（旧版保存的越界位置、窗口缩小后会自动夹回视口内并保存）；**四边和四角共 8 个手柄**都可缩放；位置、尺寸持久化；同一线程复用同一个浮窗；删除线程会自动关闭其浮窗。插件自带浮窗最小 300×220；从右侧栏拖出的 DSH 原生「追问」浮窗同样支持四边和四角共 8 个手柄缩放（最小 220×140），调整后写入该会话的右侧栏浮窗布局（仅作用于内含本插件面板的原生浮窗）。
- **浮窗层级**：浮窗通过 portal 挂到页面顶层，始终显示在 DSH 侧栏、抽屉和原生态浮窗之上；**点击哪个浮窗，哪个就切换到最前**（键盘聚焦也会置顶）。
- **浮窗跟随会话**：插件自带浮窗只在所属会话显示；切换到其他会话时，原会话的浮窗会隐藏（不会关闭，位置、尺寸和内容保留），切回原会话时恢复显示。线程历史与浮窗状态都按会话隔离，不会串到别的会话；DSH 原生拖出的浮窗同样随右侧栏按会话保存。
- **拖出预览**：从右侧栏拖出「追问」页签时，指针一旦离开停靠区域，鼠标旁会出现浮窗形状的预览与提示「拖到空白区域松开，创建浮窗」，松手即由 DSH 创建浮窗。
- 每条助手回答下方标注使用的「模型 · 推理强度」。

## 语义（重要）

- 追问面板和浮窗的模型调用不写入主会话的 session event log；**主会话的后续轮次看不到追问内容**（已确认的可接受行为）。
- 追问能看到：主会话当前的可见文本上下文（经 `sessionQuery.readSurface`，含压缩后的有效消息面）+ 祖先追问线程 + 当前线程历史 + 引用的选中文本。
- 每个会话的线程保存在浏览器 `localStorage`（`dsh-followup.v1.<sessionId>`，按会话隔离）；浮窗布局保存在 `dsh-followup.floats.v1`；界面缩放比例保存在 `dsh-followup.zoom.v1`。**换浏览器/清除站点数据会丢失**，不会上传到主会话存储。
- 主会话上下文在每次提问时从 host 实时读取，因此追问能跟上主会话的最新进展。

## 安装

把 `target` 指向本仓库目录的绝对路径，例如：

```
plugin_manager action=install_bundle target="<dsh-followup 目录的绝对路径>"
```

安装后可用 `plugin_manager action=list_plugins` 查看 `dsh-followup` 的 `application` 状态；若 DSH 提示替换后需要重启，请重启 DSH。Web 端刷新页面后生效。

也可以先克隆本仓库到本地任意目录，再把 `target` 指向克隆出来的 `dsh-followup` 文件夹安装。

查看 `CHANGELOG.md` 了解各版本改动；每次改动都有独立的 git 提交记录。

## 包结构

| 文件 | 作用 |
| --- | --- |
| `package.json` | 插件元数据：`dsh.bundle.patch`、`dsh.client`（web 端、依赖的 UI 插件包）、`exports`（`./client`、`./locale/*.json`、`./icon`） |
| `cordis.patch.yml` | bundle patch：插入 `dsh-followup` 插件行 |
| `index.js` | Host 半区（纯 ESM）：`/followup/api/catalog`、`/followup/api/ask`、`/followup/api/image`；信任围栏；模型目录与图片限制；用 `ctx.llm.stream` 直连 LLM 流式输出 |
| `client.js` | Client 半区（手写 loader 模块，无构建）：主聊天左键选区「侧边栏追问 / 浮窗追问」按钮、右侧栏页签 `followup`、面板/浮窗 UI、共享线程与浮窗存储 |
| `locale/zh.json`、`locale/en.json` | 插件标题与描述 |
| `icon.svg` | 插件图标 |
| `USAGE.md` | 使用说明（给使用者） |
| `CHANGELOG.md` | 版本变更记录（每次功能改动说明） |
| `LICENSE` | MIT 许可 |

## Host API

两个路由都只接受 `POST`，需要 DSH 侧 `webServer` 的信任校验（loopback / trustedHosts / Origin 同源等），并返回统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message } }`（`/ask` 读流前失败才会返回 JSON 错误）。

- `POST /followup/api/catalog`：返回 `{ default, routableProviders, groups: [{ id, name, models: [{ id, name, inputModalities: [...], reasoning?: { efforts: [{ id, name, description? }], defaultEffort? }, ... }] }], failures, limits: { maxImageBytes, maxImagesPerMessage, maxMessageImageBytes, maxImagePixels, maxImageDimension, mediaTypes } | null }`。
- `POST /followup/api/ask`：请求 `{ sessionId, quote, question, model: { provider, model, reasoningEffort? }, history, ancestorThreads, locale, images?: [{ mediaType, data, name? }], imageRefs?: [{ attachmentId, mediaType, bytes, width, height, name? }] }`；`200` 时响应 `Content-Type: application/x-ndjson`，事件行为 `{"type":"delta","text":"..."}` / `{"type":"images","images":[...]}` / `{"type":"done","reason":"..."}` / `{"type":"aborted"}` / `{"type":"error","message":"..."}`；输出额度耗尽或无正文时 `error` 另带 `code`（`output-limit` / `empty-answer`）。客户端断开或请求中止会 abort 上游 LLM 流。
- `POST /followup/api/image`：请求 `{ ref: ImageAttachmentRef, locale }`；返回 `{ ref, data }`（base64），用于在面板/浮窗中显示已发送的图片。

## 已知限制

- **浮窗只能在 DSH 窗口内拖动**（可到窗口任意位置，但不能拖出桌面应用窗口）。这是 Electron 渲染页面的边界；已确认按“窗口内任意拖动即可”执行。
- **Windows 原生窗口按钮始终在浮窗之上**：最小化、最大化、关闭按钮是 Electron 系统级 Window Controls Overlay，网页内容（包括本插件浮窗）无法覆盖或隐藏它们。浮窗仍可移动到右上角，重叠时标题栏会自动避开按钮区域，使浮窗自己的标题和「×」仍可点击。
- 主聊天「侧边栏追问」「浮窗追问」按钮只在原生「引用文本」按钮显示时出现（选区需落在同一条消息的文本区域内）；跨消息选区或非文本区域不会出现。侧边栏文件预览则直接在选区附近显示这两个按钮（选区需完全位于同一文件预览的正文内）。
- 主会话流式生成时，选区交互由 DSH 聊天层的原生手势规则决定（不提供跨流式选区）。
- 面板/浮窗内的嵌套追问是左键选区工具条；主聊天右键菜单保持浏览器/DSH 原生，不再被插件替换。
- 线程历史存在 localStorage，容量约 5MB；超过 80 个线程会从最旧的删除。浮窗位置和尺寸也存在 localStorage。
- 首次进入某个追问面板时，左侧会话的上下文与模型列表是异步读取的。

## 开发与排查

- 浏览器控制台日志前缀：`[dsh-followup]`。
- 语法检查（PATH 无 node 时，用 Electron 内置 Node）：

```
$env:ELECTRON_RUN_AS_NODE='1'
Start-Process -FilePath $env:DSH_NODE_EXECUTABLE -ArgumentList '--check','client.js' -NoNewWindow -Wait -PassThru
Start-Process -FilePath $env:DSH_NODE_EXECUTABLE -ArgumentList '--check','index.js' -NoNewWindow -Wait -PassThru
```

- Host 侧路由校验失败时返回 401/403（非信任请求）；LLM 参数错误返回 400 的 JSON 信封。
- 每次改动都单独做成一个 git 提交，提交信息写清楚改了什么；版本变化记录在 `CHANGELOG.md`。

## 许可

MIT
