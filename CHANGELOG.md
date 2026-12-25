# Changelog

All notable changes to `dsh-followup` are recorded here. Each change is also a separate git commit with a descriptive message (`git log`).

## [0.2.22] — 2026-12-25

### Fixed

- 修复从右侧栏拖出的浮动文件预览中，选中文字后「侧边栏追问」「浮窗追问」按钮被浮窗盖住的问题：选区工具条改为通过 portal 挂到页面顶层，现在稳定显示在浮动文件预览之上，不再藏在浮窗下面，也不会只剩边缘露出。

## [0.2.21] — 2026-12-25

### Added

- 带引用文字的追问线程支持空输入按 `Enter`（或点「发送」）直接请求解释选中内容：输入框为空或只有空白时自动发送「请解释这段文字。」；输入框提示会说明这一行为。自己输入的追问、没有引用文字的直接提问以及只发送图片时的原有用词保持不变。

## [0.2.20] — 2026-12-24

### Fixed

- 修复在 `dsh-better-sidebar` 的「文件」面板里选中文字后不出现追问按钮的问题：现在 Markdown 预览里的选区会正常弹出「侧边栏追问」「浮窗追问」；同一文件面板中由 CodeMirror 呈现的文本（代码、纯文本、Markdown 编辑模式等）也可以选中追问。继续兼容 DSH 自带的文档预览，并排除标题栏、按钮、输入框等非正文区域。

## [0.2.19] — 2026-12-24

### Added

- 支持在侧边栏打开的文件预览里选中文字后追问：Markdown、代码和纯文本预览中拖选一段文字并松开后，选区附近会出现「侧边栏追问」「浮窗追问」两个按钮，和主聊天一样可选择在右侧栏面板或浮窗中打开，并带上当前会话的上下文。只接受同一文件预览正文内的选区，不会对预览标题栏、按钮、输入框或插件自身界面误触发；聊天与追问回答里的选区交互保持不变。

## [0.2.18] — 2026-12-23

### Changed

- 放宽追问浮窗的可活动范围：现在四个方向都能到达 DSH 窗口的最外围，包括最上端的标题栏/菜单区域，以及最下端、最左和最右边缘，不再为顶栏预留空白。浮窗移动到标题栏上方时仍可按住标题栏拖动；位置和尺寸限制同步改为整个视口，旧的越界位置会自动校正。
- Windows 的最小化/最大化/关闭按钮由 Electron 原生窗口控件覆盖层绘制，始终显示在网页内容上方，纯插件无法盖住或隐藏这些系统按钮。当浮窗与右上角按钮区域重叠时，浮窗标题栏会自动在右侧留出空间，使标题和浮窗自己的「×」关闭按钮保持可见、可点击，避免与系统按钮冲突。

## [0.2.17] — 2026-12-23

### Changed

- 追问线程顶部的引用卡片改为默认折叠：只显示「引用」和一行文本预览，长公式或大段文字不再占用大量高度；点右侧的小按钮「展开」可查看完整引用，点同一位置的「收起」恢复折叠。展开/收起按钮始终固定在右侧，可以连续来回点击；不同线程互相独立，切换线程时默认折叠。

## [0.2.16] — 2026-12-23

### Added

- 侧边栏「追问」面板与追问浮窗支持按住 `Ctrl`（macOS 也可用 `Cmd`）滚动鼠标滚轮缩放整个追问界面：按 10% 档位在 60%–150% 之间调整，向上滚放大、向下滚缩小；只缩放追问界面，不影响 DSH 页面本身。侧边栏与从右侧栏拖出的原生浮窗共用缩放比例，插件自带浮窗各自独立记忆；缩放比例保存在本机 `localStorage`，刷新后保留。

## [0.2.15] — 2026-12-22

### Fixed

- 修复追问只显示「（没有文本输出）」的问题：推理强度等思考过程与正文共用输出额度，原先固定 2048 token 的上限可能在思考阶段就被耗尽，模型来不及生成正文；界面却把 `max-tokens` 当成正常结束。现在追问默认申请最高 16384 token，并按模型默认上限与上下文窗口自动收缩；若仍达到输出上限（包括已有部分正文）或没有返回正文，会明确提示原因并提供「重试」。旧版本留下的空白回答也会显示说明和「重试」按钮。

## [0.2.14] — 2026-12-22

### Fixed

- 修复追问浮窗拖到 DSH 上边栏后标题栏被遮挡、无法关闭或整体拖动的问题。浮窗现在只能停在窗口标题栏和 DSH 顶部导航栏下方；拖动标题栏、向上缩放或恢复已保存的越界位置时都会自动夹回顶栏下方并持久化。DSH 顶栏布局异步稳定或高度变化时，已打开的浮窗也会自动重新避让，不需要手动移回。

## [0.2.13] — 2026-12-21

### Fixed

- 修复从右侧栏拖出的 DSH 原生「追问」浮窗只能从右下角缩放的问题：八个缩放手柄之前用原生 DOM 样式写入了不带单位的数字，浏览器丢弃了宽高和偏移量，手柄实际为 0×0，完全无法点中。现在所有长度都显式带 `px`，四边和四角均可拖动预览大小，松手后写回该会话的浮窗布局。

## [0.2.12] — 2026-12-21

### Fixed

- 追问浮窗跟随所属会话：只显示当前会话的插件浮窗；切换到其他会话时，原会话的浮窗隐藏但保留，切回原会话后恢复（位置、尺寸、内容不变）。不会把其他会话的浮窗带到当前会话，也不影响 DSH 原生浮窗。

## [0.2.11] — 2026-12-21

### Fixed

- 从右侧栏拖出的 DSH 原生「追问」浮窗现在也支持用上、下、左、右四条边和四个角（共 8 个手柄）调整大小，不再只有右下角可用；拖动时实时预览，松手后写入该会话的右侧栏浮窗布局。只作用于内含本插件面板的原生浮窗，不影响其他插件或 DSH 自身的浮窗，也不会改动 DSH 源码。

## [0.2.10] — 2026-12-21

### Added

- 主聊天选区工具栏新增「浮窗追问」按钮，并把原来的「追问」明确为「侧边栏追问」：选中正文文字后可直接选择在侧边栏面板或浮窗中追问；「浮窗追问」会新建线程并直接打开浮窗，自动聚焦输入框。原生的「引用文本」按钮、选区交互和右键菜单保持不变。

## [0.2.9] — 2026-12-19

### Changed

- 用户消息的文字更大、更醒目（14px、中等字重）。

## [0.2.8] — 2026-12-19

### Changed

- 追问面板与浮窗里的消息布局：用户提问**靠右显示**，并带有明显的圆角消息框（背景、边框与内边距）；助手回答仍靠左显示。图片消息也放在右侧消息框内。

## [0.2.7] — 2026-12-19

### Added

- **直接提问**：追问面板顶部新增「直接提问」按钮，空面板也可以从欢迎页直接开始；直接提问的线程没有引用卡片，沿用相同的上下文、模型与推理强度设置。
- **图片追问**：输入框旁新增「图片」按钮，支持选择文件、粘贴或拖入图片；发送前显示缩略图并可移除；图片按 DSH `attachments` 服务的限制校验，并在模型不支持图片输入时提示。
- 图片保存在 DSH 的附件存储中；线程只记录 `ImageAttachmentRef`，历史消息中的图片会随下一次提问一起提供给模型。新增 `POST /followup/api/image` 用于读取并显示已存储的图片；`/catalog` 现在返回每个模型的 `inputModalities` 和图片大小限制。

## [0.2.6] — 2026-12-17

### Changed

- Removed personal attribution from the package: `LICENSE` now names `dsh-followup contributors`, `package.json` no longer carries repository/homepage/bugs links, and `README.md` no longer contains personal clone/SSH instructions. New commits use the neutral author `dsh-followup contributors`.

## [0.2.5] — 2026-12-15

### Changed

- Streaming answers no longer follow the bottom of the transcript. When a question is sent (or a thread is opened), the newest user question is pinned to the top of the message area once the content exceeds the viewport; the answer grows below without moving the view. Any manual scroll, wheel, key, touch or pointer interaction in the message area releases the pin.
- `ArrowUp` / `ArrowDown` scroll the transcript by one step and `PageUp` / `PageDown` page it, both in the sidebar panel and in floating windows. The keys work when focus is on the message area or any non-input control in the thread, and in the composer while it is empty; once typing or selecting inside the composer, normal caret behavior is kept.

## [0.2.4] — 2026-12-15

### Fixed

- Clicking 「追问」 while the right sidebar already has a 「追问」 page now always creates the new thread in that existing page. The old code skipped `openTabIn` when the tab already existed, so the panel never received the new navigation params; the request only appeared in the fallback floating window after the retry timeout.
- Removed the automatic floating-window fallback entirely. Clicking 「追问」 only opens/updates the right-sidebar panel; floating windows are created only by the user dragging the tab out or choosing 「浮窗追问」.
- The composer focus now targets the sidebar panel's own root and retries across a few frames, so the cursor reliably lands in the new thread's input box even when floating windows also exist.

## [0.2.3] — 2026-12-15

### Fixed

- The 「追问」 pill could disappear between pointerdown and click: the native 「引用文本」 surface hides on pointerdown, and the 150ms selection poll then unmounted our bar before the click fired. The bar now stays mounted while the pointer is pressed on it and only re-checks after pointerup/pointercancel.
- Opening the sidebar now verifies that the follow-up panel body is actually rendered and on-screen for the selecting Session (DOM rect check, not only service flags) and that the request's thread was created before treating the open as successful; otherwise it keeps retrying and falls back to a floating window.
- Opening errors from the selection bar are caught and logged instead of silently abandoning the click.

## [0.2.2] — 2026-12-15

### Fixed

- Clicking 「追问」 in the main chat now always reveals a follow-up: the open targets the selecting Session explicitly, retries while the sidebar service/Session store is still settling, expands a collapsed right column, focuses the 「追问」 tab in the mounted Session, and falls back to a floating window if the sidebar still cannot show it.
- Clicking, dragging or focusing any floating window reliably raises it above every other floating window: a native document capture listener (pointerdown/mousedown/focusin) raises the clicked window immediately, `focusFloat` now handles windows that share the top stacking value, and windows render in ascending z order. This also fixes nested windows that appeared stuck below newer ones.

## [0.2.1] — 2026-12-15

### Added

- Follow-up answers render through DSH's built-in Markdown renderer while streaming (code blocks keep the copy button; plain-text fallback if the renderer is unavailable).
- Dragging the 「追问」 sidebar tab out of every dock surface shows a floating-window ghost under the pointer ("拖到空白区域松开，创建浮窗").
- Floating windows are portaled above the DSH frame (sidebar, drawer, native floating layer); clicking or focusing a window raises it to the top, and nested selection toolbars are portaled too.

### Changed

- New follow-up threads (including nested children) default to reasoning effort `low` when the chosen model offers it; changing the model also picks `low` if available.
- README/USAGE updated and package version bumped to 0.2.1.

## [0.2.0] — 2026-12-15

### Fixed

- Primary buttons (发送 / 追问) showed no visible label in the dark theme. They now use the primary button fill token with `--dsw-alias-label-primary-foreground` text.

### Added

- **Floating follow-up windows**: nested follow-ups can open in a floating window on the frame-wide overlay (`shell.overlay`); the same thread reuses and focuses its existing window, and deleting a thread closes its windows.
- **Floating window dragging and resizing**: drag inside the DSH window anywhere; resize from all four edges and four corners (8 handles); minimum size 300×220; position/size persisted in localStorage.
- **Left-select entry in the main chat**: selecting text with the left mouse button shows a 「追问」 pill next to the native 「引用文本」 pill, using the native text-interaction surface as the visibility/position anchor.
- **Nested selection toolbar**: selecting text inside the panel or a floating window shows 「追问 / 浮窗追问 / 复制」.
- Shared per-session thread store used by the sidebar panel and all floating windows, including cross-tab storage sync.

### Changed

- Model and reasoning-effort selectors moved below the composer textarea (panel and floating windows).
- Nested follow-up entry changed from right-click to left selection.
- Removed the plugin's right-click text-interaction surface and interaction registration; the native right-click menu and the built-in 「引用文本」 flow are untouched.
- Documentation, package version, README and USAGE updated for the new interactions.

### Notes / limits

- Floating windows stay inside the DSH window (confirmed scope: drag within the window); they cannot leave the application window from a web plugin.
- Threads are kept in localStorage per session; floating-window layouts are kept in localStorage.

## [0.1.0] — initial import

- Single right-sidebar 「追问」 panel with session-context follow-ups, nested threads and history.
- Per-thread model and reasoning-effort selection; streaming answers with stop and retry.
- Host API: `POST /followup/api/catalog` and `POST /followup/api/ask` (stateless; reads the main session surface live; never writes the main session log or creates a session).
