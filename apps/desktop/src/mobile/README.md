# 移动端（Android）开发约定

这份文档给改 `src/mobile/` 的人看。构建、调试、踩坑见 [`docs/HANDOFF-ANDROID.md`](../../../../docs/HANDOFF-ANDROID.md)。

## 目录约定（先看这条再新建文件）

**安卓专用代码一律放在 `apps/desktop/src/mobile/`**，不要放进 `core/`、`editor/`：

| 放哪 | 判断标准 |
| --- | --- |
| `mobile/` | 只有手机端会用（`MobileApp`、抽屉、手机工具栏、`welcomeMobile.ts`…） |
| `core/`、`editor/` | 桌面和手机都要用（`outlineTree.ts`、`extensions.ts`、`notebook.ts`…） |

唯一的例外是**纯文案素材**：`welcome-mobile.md` 放在 `src/fixtures/`，和桌面欢迎页 `welcome.md` 同目录，
因为它是内容不是代码。需要新增图片也放 `src/assets/`，不要放进用户笔记区的 `.img/`。

反例（2026-12-13 修过一次）：`welcomeMobile.ts` 一开始放进了 `core/`，虽然只有手机端引用，
但按约定应该在 `mobile/` 下。

## 一句话模型

**手机是「浏览优先」的阅读器，不是缩小版的桌面编辑器。** 默认只读，点一下正文才进编辑。

## 浏览态 / 编辑态（最重要的一条）

编辑器默认 `setEditable(false)`，处于**浏览态**；用户点一下编辑区才进**编辑态**（同时把光标放到点到的位置、弹出输入法）。

> 搜索相关的行为按这条规矩定：**全局搜索跳转、笔记内查找/替换都是浏览态行为**——只滚动 + 高亮，不 focus 编辑器、
> 不 `setEditing(true)`；点进笔记/跳完匹配会把还开着的输入框 blur 掉（收起键盘），不让键盘/工具栏把阅读区挤成一小条。

| | 浏览态（默认） | 编辑态 |
| --- | --- | --- |
| 点正文 | 进编辑态 | 移动光标 |
| 输入法 | 不弹 | 弹 |
| 横滑 | **任意位置**横滑都能开：左→右文件目录，右→左大纲（表格上除外） | 只认屏幕边缘 24px，避免抢文本选择 |
| 表格上拖动 | **横向滚动看表格** | 选中单元格内容 |
| 大纲点标题 | 只滚动，不动光标 | 只滚动，不动光标（不抢焦点） |

规则来了就是为什么：

- **不要在任何「显示内容」的操作里 `focus()`**。大纲跳转、打开笔记、翻目录都只滚动，一旦 focus 就会顶出输入法，把阅读打断。
- **打开抽屉 = 自动退出编辑态**（`setEditing(false)`），这样关掉抽屉后手势和浏览行为一致。
- **点标题栏或编辑工具栏的空白处 → 退出编辑态、回到浏览态**（同时收起键盘）：顶栏那一行和 `EditorToolbar` 栏子都挂了
  `onClick`，点在 `button/input/select/textarea/a` 上不处理（各管各的），其余（空白、标题文字、padding 区）就
  `setEditing(false)`（编辑态 effect 里本来就会 `editor.commands.blur()`，键盘跟着收）；工具栏用 `onDismissEditing` 回调。
- 编辑态是「一次性」的：离开这篇笔记、开抽屉时都会退回浏览态。不要把它做成持久状态。
- **大纲跳转用瞬时滚动 + 顶栏偏移**：不用 `scrollIntoView({ block: 'start' })`——它会把标题顶到视口最上面，正好被 sticky 顶栏盖住（用户反馈「跳得偏高，要手动往下滑一点」）。现在按 `topBarRef.offsetHeight + 12` 算出目标位置再 `window.scrollTo`。平滑滚动也去掉了：长文档要好几秒，还会被关抽屉的重渲染打断。
- **`history.scrollRestoration` 必须是 `'manual'`**（`MobileApp` 挂载时设置）。关抽屉走的是 `history.back()`，浏览器默认会在历史回退时恢复当时的滚动位置，于是大纲刚跳过去就被拉回原处——这个坑查了很久，别再动它。

约束带来的好处：浏览态下拖拽天然不会移动光标/选中文字，所以它可以直接当手势用（表格横滑、边缘开抽屉）。**手势判定优先于文本选择**，这是我们故意选的，不是 bug。

## 术语

| 用户看到 | 内部可以说 |
| --- | --- |
| **文件目录** | 文件树 |
| **笔记区** | notebook / workspace |
| **大纲** | outline |

「文件目录」「笔记区」是产品约定名词，UI 文案只能用这两个；「文件树」只出现在内部文档里。

## 结构

```
编辑页
├── 顶栏：☰（开左抽屉）· 标题 · 大纲（开右抽屉）      ← 没有返回按钮
├── 正文：浏览态 / 编辑态
├── 左抽屉「文件目录」：搜索框 · 排序 · 换区 · 新建输入行（可选）· NoteTree
└── 右抽屉「大纲」：MobileOutline
```

- 顶栏**没有返回按钮**：进编辑器之后换笔记一律走左抽屉。
- 整屏的文件目录（`NoteTree` 平铺在页面里）只在「还没打开笔记」时出现——首次选完笔记区、或重启后还没点进某篇。这个界面保留 `新建`。
- **新建的入口有两个**：整屏目录右上角的「新建」（建在根目录，`createParent=''`）；以及**长按文件夹行弹出的菜单里的「新建笔记」**（建在该文件夹里）。后者会在抽屉顶部插一行「新建到「某文件夹」」+ 输入框 + 确定/取消，建完直接打开新笔记。
- 抽屉本身是 `SwipeDrawer`：手势 + 遮罩 + 工具栏槽（`toolbar`）。

## 欢迎页（首次启动）

没选过笔记区时（全新安装 / 清过数据），`MobileApp` 会把 `welcomeMobile.ts` 的正文塞进编辑器，
当成一篇**虚拟笔记**（路径 `mdynote:welcome`）：

- 复用现有编辑器渲染，不另写 Markdown 渲染；
- `save()` 和 `openNote()` 对它直接 return——不读盘、不写盘；
- 不写 `ui-state-mobile.json` 的 `activePath`，也不写 `localStorage['mdynote:last-note']`，
  否则下次启动会去读一个不存在的文件；
- 欢迎态顶栏只保留「打开笔记区」，没有 ☰ 和大纲。

文案在 `src/fixtures/welcome-mobile.md`，**按手机重写**，不要照搬桌面那份（桌面写的是标签页、快捷键那些）。

## UI first（移动端的设计理念）

**界面先动，后台再干。** 手机上任何一次落盘操作都是慢的（SAF 读 → 建 → 写 → 删 → 改链接，
R17 上实测一次移动 **4 秒**）。如果按「等操作完成再刷新界面」写，用户看到的就是点了没反应。

### 规矩

1. **先在内存里算出操作的结果**，立刻 `setState`：列表、排序、展开状态、当前笔记路径、光标/滚动记忆的键
   全部按「操作已完成」的样子更新。
2. **再异步执行真实操作**（`invoke`），期间界面已经是对的。
3. 成功后再**后台重扫**校正（不阻塞、不弹 busy）。
4. 失败就**回滚到操作前的快照** + 报错——这是 UI first 唯一的代价，所以快照必须完整。
5. 重扫结果**不能覆盖在途操作的乐观状态**：用 `movesInFlightRef` 这类计数器，操作没回来之前
   丢掉扫描结果，等最后一个操作回来再刷新。

### 派生状态要一起改（最容易漏）

以「移动」为例，`entry.path` 变了之后要同步：

| 状态 | 内容 |
| --- | --- |
| `notebook.entries[].path` | 移动的是文件夹时，子孙路径要一起换（`remapPath` 前缀替换） |
| `treeExpanded` | 里面存的是文件夹路径 |
| `outlineCollapsed` / `cursor` / `scroll` | 键都是笔记路径，不换就丢记忆 |
| `activePath` | 动的正好是当前笔记时 |
| `localStorage['mdynote:last-note']` | 同上，否则下次启动读不到 |

### 适合 / 不适合

- **适合**：移动、重命名、删除、新建——结果可以本地推出来。
- **不适合**：打开笔记、换区、扫描——结果必须来自磁盘，乐观更新会变成撒谎。

### 实测（2026-12-13，R17）

移动一篇笔记到 `0默认`：点击后 **60ms** 树上的行已经出现在目标文件夹（0默认 7 项 → 8 项），
后端真实移动 **4076ms** 才完成。用户感知到的就是「一下就移好了」。

### 启动（非首次启动）：上一篇笔记先上，其余全放后台

R17 实测（`window.__mdynoteBootTimings` 里各阶段的 `performance.now()` 毫秒）：

| 阶段 | 优化前 | 现在 |
| --- | --- | --- |
| JS 开始执行（module） | ~1400 | 650–1250（看 WebView 代码缓存冷热） |
| **笔记显示出来（noteShown）** | ~1900 | **~1030–1550** |
| 树可用（缓存目录 `treeFromCache`） | ~10700（等扫描+对账） | **~1s** |
| 扫描结果换上（`entriesSet`） | ~11400 | ~6.5s（后台） |
| 外部移动检测（`reconcileMoves`） | ~11400 | ~6.5s（只读被移动那几篇） |
| 「链接对不上」全量修复（`repairMismatches`） | ~11400（挡在树前面） | 扫描后 2s 起，后台（读上百篇 ~4s） |

顺序（`MobileApp`）：

1. `load_notebook_root` → 读 localStorage 的 `mdynote:last-note` → 立刻 `read_note` 上一篇 → `setContent` → `booting=false`。
   **在这之前不读 ui-state、不扫描**（以前 ui-state 约 300ms、扫描+对账约 9.5s，都和首屏抢盘）。
2. 笔记出来后 `afterNoteShown()`：
   - `restoreTreeFromCache`：上次扫完并合并 meta 的 entries 存在 `mdynote:tree-cache`（`notebook` 变了 800ms 防抖写），
     抽屉立刻有树，不用等扫描；
   - `loadMobileUiState`（~130ms，先单独读）→ `applyUiState`。启动时没等它就把笔记显示了，所以光标/滚动在它到了之后补一次
     （用户已经开始输入就不动）；ui-state 里 activePath 和刚恢复的不同（localStorage 过期）才切过去；
   - `startScan()`：`scan_notebook` → 读 meta → `setNotebook`（`adoptMeta`，树换成新鲜结果）→ `reconcileMoves`（快）→
     `setTimeout(2000)` 后 `repairMismatches`（慢，后台）。`reconcileExternalChanges` 拆成
     `reconcileMoves` / `repairMismatches` 两半——以前合在一起，4 秒的「链接对不上」修复把树拖到 10.7s 才出来。
     外部移动检测要用 **adopt 之前的 meta**（adopt 会把新路径写进 meta，之后就判断不出移动了），所以在 `adoptMeta` 前先
     `computeStablePathMoves` 算好再传进去。
3. 笔记没显示完之前，`visibilitychange` 回前台的 `refresh()` 不跑（`bootingRef`），免得和启动扫描抢 `ContentResolver`。
4. 调试：`window.__mdynoteBootTimings` 里是各阶段毫秒数（CDP 直接读）；`is_debug_build` 的状态条规则不变。

## 和桌面端共用 meta.yaml（创建 / 修改时间）

`.mdynote/sync/meta.yaml` 是全端共用的创建/修改时间表（桌面、Linux、macOS、iOS、鸿蒙、安卓）。
移动端读写口径在 `mobile/mobileMeta.ts`，YAML 读写、时间规范化直接用桌面端的
`core/meta.ts` + `core/time.ts`（`loadNotebookMeta` / `saveNotebookMeta` / `normalizeBeijingInstant`）。

- **安卓扫描拿不到文件时间**：Rust 的 SAF `walk` 里 `created/modified` 都是 0。所以合并时：
  - 条目在 meta 里有记录 → 沿用 meta 的 `created`、`modified`，以及笔记的 `contentHash`；
  - 新条目 → `created = 现在`，`modified` 也以现在初始化；
  - 附件（kind=file）不进 meta（和桌面端一致），时间留 0。
- 匹配规则和桌面端一致：**id 优先、路径兜底**；笔记的 id 来自 frontmatter，文件夹 id 安卓读不到，
  所以从旧 meta 里**保留**（下次桌面写回也不会丢）。
- 合并后把规范化过的 meta 写回（和桌面端 open 时一样）；每次 `refresh()` 先 flush 内存里的 meta，
  再整份读回，避免旧文件把刚更新的时间盖掉。
- 保存笔记：对 `frontmatter + 正文` 算规范化内容 hash（行尾统一，且忽略 frontmatter 的 `modified` 字段），只有旧 `contentHash` 存在且变化时
  才推进 `modified`；行尾差异不推进。同时把新的 `modified` 写进笔记 frontmatter，2 秒防抖落盘，切后台/退出时补写。
  旧记录没有 `contentHash` 时，`openNote` 会先补指纹但不改 `modified`。新笔记创建时同时写入 `id` 和 `modified`。
- meta 顶层 `update`（Unix 毫秒）是 meta 自身的版本时间：entries 实际变化时推进；安卓保存内容、重命名/移动、增删笔记/文件夹、`contentHash` 回填、外部路径 remap 等都会更新它。
- 桌面端的 meta.yaml 冲突按顶层 `update` 直接取整份最新版本，自动丢弃冲突副本，不询问用户；`update` 缺失/相等时回退文件 mtime。
- 重命名/移动：`remapMetaPaths`（目录下条目一起改）；删除：`removeMetaPath`（连带子孙）。
- 排序（创建/修改时间）用的是合并后的毫秒值 —— 以前安卓 `created/modified = 0`，按时间排是乱的。
- 扫描会读出笔记头里的 `modified`；如果它比 meta 新，合并时采用较新的时间。

## 不支持的格式：照样显示，点开会提示

- 文件树现在和桌面端一样显示 `kind = file` 的附件（图标 `PaperClipOutlined`，副标题是路径），
  不再过滤掉；`.img` 之类隐藏目录本来就不可见。
- 点附件不会读盘，只弹一个「仅提醒」小窗（自动消失）：`无法打开此格式：xxx.pdf（仅支持 Markdown 和纯文本）`。
- 提醒统一走 `NoticeDialog`（见「提醒/确认弹窗」），实现见 `MobileApp.openEntry`。

## 提醒 / 确认弹窗（`NoticeDialog`，三种形态）

以前是三个贴在页面里的横幅：淡黄色 `notice`（4 秒）、红色 `error`（一直留着）、删除确认条（顶部 + 删除/取消）。
现在统一成屏幕居中的小窗，浅色主题底（`#fdf3dc`、边框 `#e6cfa0`、字 `#6b5320`、主按钮 `#b08a5a`、危险 `#b5534a`），
`createPortal` 挂到 body，z-index 69/70（盖住抽屉/菜单）。三种形态：

| 形态 | 行为 | 用在哪 |
| --- | --- | --- |
| `info` 仅提醒 | 4 秒自动消失；点遮罩、安卓返回键也关掉 | 打开不支持的附件（`无法打开此格式…`） |
| `confirm` 需确认 | 只有「确定」按钮；点遮罩、按返回键都**不**生效 | 外部移动后提示「检测到文件已被移动，图片链接已更新」、图片链接不一致已自动修正、所有「出错了」 |
| `confirm-cancel` 需确认且可取消 | 取消 / 删除（危险色）两个按钮；点遮罩 = 取消，返回键 = 取消 | 删除笔记/文件夹（`删除「xxx」？`） |

安卓返回键：**不走原生 `mWebView.goBack()`**（R17/WebView 77 上它会让 RenderThread 报 `eglCreateSyncKHR failed` 后 SIGABRT 崩溃，
2026-12-16 实测；JS 的 `history.back()` 不会）。`MainActivity` 的 `handleBackNavigation=false`，自己注册
`OnBackPressedCallback`，调 JS `window.__mdynoteHandleBack()`：
- 有弹窗时：`confirm` 形态只吞掉返回（不关，也不退出）；`info` / `confirm-cancel` 关闭它（= 忽略 / 取消）；
- 没有弹窗时：先问 `window.__mdynoteHandleTreeBack()`（`NoteTree` 的长按菜单/重命名对话框开着就关掉）；
- 再关查找条（`findOpen`）；**再退编辑态（`editing` → `setEditing(false)`，回到浏览态）**；再关抽屉；都没有就返回 `false`，由系统退出。
- 注意：**输入法显示时，第一次返回键是被系统/输入法拿去收键盘**，Activity 收不到这次事件（Android 平台行为），
  所以「编辑态 + 键盘开着」要按两次：第一次收键盘，第二次退到浏览态；键盘已经收起时（编辑态但没键盘）一次就退。
弹窗/抽屉仍会压 history 记录，但只用于自己 `history.back()` 清理（`ownBackPops` 计数避免误关新弹窗）。

框架侧盘点：Tauri 核心**不带**提示 UI；官方 `plugin-dialog` 只给原生弹窗（`message` / `ask` / `confirm`，系统样式、
`message` 也要点确定，不能自动消失、不能套主题色），`plugin-notification` 是系统通知栏；本项目都没装
（只装了 log / clipboard-manager / android-fs）。桌面端用的 antd `message` 在 WebView 77 上 CSS 不兼容，所以移动端自己写。

## 笔记内查找 / 替换（顶栏放大镜，`MobileFindBar`）

入口在顶栏「大纲」图标左边（`aria-label="查找"`），笔记打开时（浏览态 / 编辑态都）可见；点一下标题栏下面
展开查找条，再点一下（或关闭按钮 / 安卓返回键）收起。

**复用桌面端逻辑（和 `shell/FindBar` 行为一致）**：
- `core/find.ts`：`findInDocument`（正文文字 + 公式 LaTeX，不匹配 Markdown 标记）、
  `pickFindMatchIndex`（从当前光标/选区找下一个/上一个，到这绕回）、`selectFindMatch`（设选区 + 把匹配本身滚到视口 35%）；
- `SearchHighlight` 扩展：`setSearchHighlights(matches, current)` / `clearSearchHighlights()` + `.search-hit` / `.search-hit-current` 样式；
- 替换逻辑照桌面 `replaceMarkdown` 移植（单处从当前光标往后找、全部替换倒序删改；公式内匹配不替换，弹 info 提示）。
- 不能复用的只有桌面 `FindBar` 的 antd UI（WebView 77 上失效）和 `mode='plain'` 那一路（手机 .txt 也走 TipTap）。

**行为**：
- 输入**只高亮全部匹配、不自动跳**（和桌面一致）；计数显示 `0/N`，跳过后显示 `n/N`；Enter = 下一个，Enter（替换框）= 替换；
- 点下一个/上一个：从当前选区算锚点 → `pickFindMatchIndex` → `setSearchHighlights(matches, next)` → `selectFindMatch` →
  **把查找框 blur 掉收起键盘**（跳完让匹配区域多看几行；想继续输入再点搜索框）。**不 focus 编辑器、不进编辑态**——
  查找是浏览态行为（当前匹配靠 `.search-hit-current` 标出）；
- 从抽屉/列表的搜索框点进笔记时（`openNote` 开头）会把还聚焦着的 input/textarea blur 掉，免得笔记打开了键盘还压在下面；
- 替换 / 全部替换后重新 `findInDocument` 并清掉「当前」标记；单处替换后光标停在替换文本末尾，再点继续往后；
- 关闭 / 换笔记 / 卸载时清高亮；换笔记会自动收起查找条（`activePath` 变化 → `setFindOpen(false)`）；
- 安卓返回键：查找条开着时先关它（`__mdynoteHandleBack` 里在弹窗、文件树菜单之后、抽屉之前）；
- 布局：查找条做成顶栏里的第二行（顶栏改成 column + 内部 `mobile-topbar-row` 一行），
  这样它跟顶栏一起 sticky，跳转滚动时不会跑掉；`topBarRef.offsetHeight`（光标可见性 / 大纲跳转）自动把查找条高度算进去。
- 新增 `mobile/MobileFindBar.test.tsx`（4 条）：只高亮不自动跳 + 下一个/上一个与计数、到头绕回、单处替换与全部替换、公式匹配提示且不改文档 + 关闭清高亮。

## 编辑工具栏：撤销/重做、占位文字、字色 12 色

- **撤销/重做**：第二行开头两个按钮（`UndoOutlined` / `RedoOutlined`），命令和桌面端一致
  （`editor.can().undo()` / `editor.chain().focus().undo().run()`），不可用时按钮变淡并 `disabled`。
- **占位文字**（"待选框"）：段落类型没选标题、字号没设时，下拉按钮显示 `标题` / `字号`（不是 `正文` / `默认`），
  选项列表里对应的 `p` / `default` 不再高亮。桌面端字号 Select 本来就有 `placeholder="字号"`（`value` 恒有值所以看不到），
  这里沿用同样的语义；标题 Select 桌面端没有 placeholder，没改桌面。
- **字色**：`core/colors.ts` 的 `DEFAULT_TEXT_PALETTE` 改成 12 色
  （黑 #1f2329、灰 #8a8f98、白 #ffffff、红 #e5484d、橙 #f5a623、黄 #f2cc0c、
  绿 #30a46c、青 #00b8d9、蓝 #0091ff、紫 #8e4ec6、粉 #e93e8e、棕 #8b5e3c）。
  这是桌面和移动共用的默认值，桌面新装的默认字色也一起变了；用户在 settings 里存过的自定义色板不受影响。
  高亮色板 `DEFAULT_HIGHLIGHT_PALETTE` **没动**。手机底部弹出的色板一行 6 个、两行。

## 新建 / 移动（笔记和文件夹）

**根目录新建的方案**（根目录在树里没有行，没地方挂菜单）：

- 文件目录抽屉的工具栏（排序旁边）有「新建」按钮；整屏列表顶栏也有「新建」；
- 点开后是统一的创建面板：`新建笔记` / `新建文件夹` 两个切换 + 名字 + 确定，默认是笔记；
- 目标是根目录；在某个文件夹里想让面板默认指向它，用长按那个文件夹行弹出的菜单里的「新建笔记 / 新建文件夹」；
- 长按文件夹行的菜单里同时有「新建笔记」「新建文件夹」两个入口（`NoteTree` 的 `onCreateNote/onCreateFolder`）。

创建细节：
- `createEntry` 按 `createKind` 走 `create_note` / `create_folder`；
- 名称校验：非空、不能是 `.` / `..`、不能含 `/ \ : * ? " < > |`；
- **新建时直接写稳定 ID 和 modified**：文件夹写 `${path}/.mdynote-id`（`newStableId()`），笔记写 frontmatter `id` + `modified`（`withFrontmatterId` + `withFrontmatterModified`）——
  和桌面端 `ensureNoteIds` / `.mdynote-id` 一个格式，外部移动检测才认得出；
- 新建笔记后自动打开；新建文件夹后如果父目录是折叠的会把它展开。

移动：
- 笔记：原有 `move_entry`（Rust 移动时改图片链接并返回 `links`）+ 同步 meta / images.json；
- 文件夹：新增安卓 `move_folder`（SAF 没跨目录 rename，递归读→写→删源），移动后重写里面所有 Markdown 笔记的图片链接，
  返回 `{ entry, notes: [{ oldPath, newPath, links }] }`；前端用 `remapImageNotesBatch` 一次改完图片索引、meta 前缀、ui-state 路径；
  目标列表排除自己和自己的子文件夹；当前打开的笔记在这个文件夹里时会重新读盘（链接已被后端改好）；
- 移动后走 `refresh()`；因为 meta 已经被前端同步成新路径，外部移动检测不会重复触发。

## 全局搜索（标题 / 路径 / 正文）

入口就是原来的搜索框（抽屉里、整屏目录顶栏各一个），占位文案改成「搜索标题、路径或正文」；
`query` 非空时，树被搜索结果列表（`MobileApp` 的 `MobileSearchResults`）替换，排序按钮先隐藏。

**复用桌面端的部分**（`core/search.ts` 原样复用，没另写一套）：
- `renderedPlainText(markdown)`：把 Markdown 用 marked 渲染、公式用 KaTeX 转成文字再搜索——
  所以搜不到 `**` / `#` / `]()` 这类标记，公式能搜 `\forall` / `∀`，这是桌面搜索的语义；
- `searchWorkspace(items, getBody, query, 40, getSearchText)`：先标题命中、再正文命中，返回 `{ path, title, snippet, match }`；
- `core/find.ts` 的 `findInDocument` / `selectFindMatch`：点正文命中打开笔记后跳到第一处匹配并 `setSearchHighlights` 高亮
  （`SearchHighlight` 扩展本来就在 `createExtensions` 里）。`selectFindMatch` 现在用 `coordsAtPos` 把**匹配本身**
  滚到视口 35% 处，不再用 `element.scrollIntoView` 滚父元素——父元素可能很高（手机上一个 2500px 的段落，
  「整段居中」会把匹配甩到视口上方 383px，用户看到的就是「搜索了但没跳转/没光标」）；
  手机端 `jumpToSearchMatch` **只读浏览态**：`setSearchHighlights(hits, 0)` + `selectFindMatch`，**不 focus、不进编辑态**
  （用户反馈：搜索进入编辑态 → 工具栏+输入法顶上来，能看到的内容只剩一小条；而且「不要在显示内容的操作里 focus」
  本来就是浏览态那条最重要的规矩）。想编辑点一下正文即可，和普通打开一致。以前为了「看到光标」做过的
  `setEditing(true)` + focus 那套已经移除。
  另外 `openNote` 开头会 blur 还聚焦着的搜索框（抽屉/整屏列表里那个），避免笔记都开了键盘还压在下面。
  桌面端 find 栏也用同一个 `selectFindMatch`（只改滚动到匹配本身），桌面端的 FindBar 本身就是查完把焦点留输入框。

**不能直接复用的部分**：
- 桌面的 `GlobalSearchModal` 是 antd `Modal` + `Input`，WebView 77 上 antd 6 样式整片失效 → 自己写列表；
- 桌面打开笔记区后会后台把**全部正文**预热进 `notesRef`（本机磁盘快）。手机上 SAF 逐篇读很慢，所以改成**按需**：
  一输入关键词才开始后台读，**并发 4**、每篇 `read_note` 后 `await setTimeout(0)` 让主线程喘口气，
  `renderedPlainText` 逐篇算（大笔记不卡输入），进度每 120ms 节流 `setSearchVersion` 刷新；
  标题/路径命中**立刻**显示，正文命中随索引进度补上，底部显示「正在搜索正文…已索引 x/y」（UI first）。
  查询用 `useDeferredValue`，打字不卡。

**失效规则**：
- 保存某篇（`save` 成功）→ `forgetSearchNote(path)`，下次搜索重读这篇；
- 列表变化（移动/重命名/删除/扫描结果）→ 一个 `useEffect` 把已不在列表里的 path 从索引里删掉（新路径自然下次重读）；
- `refresh()`（回前台）和换区 → `invalidateSearchIndex()` 整份作废（外部设备可能改过正文）。

**结果行**：标题/路径命中 badge「标题」；正文命中 badge「正文」+ snippet（高亮片段由 `searchWorkspace` 给）。
点正文命中 → `openNote(entry, { searchQuery })`：**浏览态**打开、滚到匹配、`.search-hit-current` 高亮，不进编辑态；
标题/路径命中 → 普通打开（同样浏览态）；两种都会先把搜索框的键盘收掉（`openNote` 里 blur）。
上限：标题命中全部列（不设限），正文命中取 `searchWorkspace` 的 40 条。

## 新建/重命名/删除/移动：不再整棵目录重扫

安卓一次 `scan_notebook` 在 R17 上要 2.6–5 秒（SAF 逐个打开文件）。以前创建、重命名、删除、移动完都调
`refresh()` 等这次扫描，界面才变——这就是「很慢」的来源。现在：

- 创建笔记/文件夹、重命名、删除：直接用命令返回的 `Entry` 改 `notebook.entries`（`setEntriesNow` /
  `commitEntries(adoptMeta(...))`，同时把 meta 合并落盘），**不重扫目录**；重命名文件夹会连子孙路径一起改，
  activePath / 光标 / 滚动 / 大纲折叠也一起 remap（`remapMobileUiStatePaths`）。
- 移动：原本就是 UI-first（乐观改列表），这次把命令成功后的那次全量 `refresh()` 也去掉了；失败照旧回滚。
- 新建文件夹：列表按创建时间升序时它会排在最下面，建完顺手滚进视野（`[data-path]` + `scrollIntoView`）。
- 重扫只留在：启动、回到前台（`visibilitychange`）、以及外部变化对账。实测 R17：新建文件夹出现 ~0.6s、
  删除消失 ~0.5s、重命名后树里标题更新 ~0.7s（之前都要 3~5s）。

## 文件树的行操作：长按 → 浮层菜单（不再有「⋯」按钮）

- 长按任意一行（文件夹、笔记、附件都行）450ms 弹出菜单（`mobile/TreeMenu.tsx`），
  点击/滑动/按返回键会把菜单收掉；松手那一下的 click 由原来的点击守卫吞掉，不会顺带打开/展开该行。
- 菜单项：文件夹 = 新建笔记 / 新建文件夹 / 重命名 / 移动 / 删除；笔记 = 重命名 / 移动 / 删除；附件 = 重命名 / 删除。
- 重命名改成居中对话框（`RenameDialog`，挂在 body 上，自动聚焦）；「移动」弹出第二层菜单列出目标（根目录 + 文件夹，排除自己和子文件夹）。
- 菜单用 `createPortal` 挂到 `document.body`：抽屉面板是 `transform + overflow:hidden`，直接画会被裁掉/定位基准错。
- 定位：**锚点是长按的手指位置**（按下时的 `clientX/clientY`，不再是整行的矩形）——手指在哪，菜单就贴在哪：
  横向从手指处往右（超屏由 `TreeMenu` 夹回，8px 边距），纵向在手指下面、放不下就翻到手指上面；
  **优先整块放下**——上下都放不下（移动目标这种几十项的）才选空间大的一边、余下滚动；
  底部固定留 16px 空白（`BOTTOM_SPACE`），列表自身也加了 `paddingBottom: 28`。
  实测：文件夹的 5 项菜单在行位于屏幕中下部时全部向上展开、`fullVisible=true`、`cut=0`；行上方空间够时仍向下。
- 高度**按整行对齐**：行高固定 42px、标题 26px、上下 padding 和 2px 边框都算进去，`maxHeight` 只取「放得下的整行」
  的倍数（底部 padding 属于滚动内容、不算可见区域），所以初始状态下不会把最后一行切成半截字。
- 菜单自己的滚动不能被抽屉的「遮罩上滑动拦截」误伤：`SwipeDrawer` 的 `touchmove` 拦截遇到
  `[role="menu"]` / `[role="dialog"]` 里的触摸直接放行（之前菜单挂在 body 上算「遮罩」，被 `preventDefault`，
  移动目标列表滑不动）。实测：adb 在移动名单里上滑，`scrollTop` 0 → 542；`测试文件夹` 的菜单 5 项完整显示、`cut=0`。
- 原来的「⋯」按钮 + 行内按钮区已删除；新建/移动/重命名/删除的调用方式不变。

## 浏览态横向滑动开抽屉：表格滚到边才让位

- 起点在表格（`.tableWrapper`）里：先让表格自己横向滚（`axis = 'table'`，不拦默认行为）；
- 表格滚到边、手指还在同方向继续滑 → 切成抽屉手势（`axis = 'x'`，开始 `preventDefault`），
  **只按「滚到边之后」的位移**算阈值（`edgeX`），避免刚好把表格滚到底就误开抽屉；
- 表格一开始就在边上（或根本不能滚）→ 直接按抽屉手势走；
- 起点在屏幕边缘 30px 内仍交给 `SwipeDrawer` 的跟手拖拽。

## 外部改名 / 移动后的图片链接修复（文件管理器、同步）

App 之外的改动（文件管理器改名、Syncthing 同步过来的移动）也要把链接修好：

- **稳定 ID**：笔记用 frontmatter 的 `id`，文件夹用 `.mdynote-id`。安卓扫描现在也会读
  `.mdynote-id`（Rust `android::read_folder_id`），以前只读笔记的 frontmatter id，文件夹永远是 None。
- **扫描 / 启动 / 回到前台**（`visibilitychange` → `refresh()`）时：
  1. 用桌面端现成的 `computeStablePathMoves(meta, data)` 按 ID 比出旧路径 → 新路径；
  2. `core/pathMoveSync.ts` 读新路径的笔记，把图片链接改成新的相对路径（和 Rust `rewrite_note_image_links` 同一套规则，
     长链接先替换；只动解析得到笔记区内的图片）；
  3. `remapImageNotePaths` 同步 `images.json` 引用，`remapMetaNotePaths` 同步 meta 路径，
     移动端 ui-state（上次笔记 / 光标 / 滚动 / 大纲折叠 / 展开）也一起换路径；
  4. 真的有链接被改写时弹顶部提示：**「检测到文件已被移动，图片链接已更新」**（`showNotice`，4 秒）。
- **同步进来的、没有路径变化**：不操作、不提示；只有检测到「笔记里的链接和图片实际位置对不上」时
  （链接解析出的路径既不在扫描结果里、也不在 `images.json` 里，但 `images.json` 里有唯一的同名图片）才自动修正，
  并提示「检测到图片链接与图片位置不一致，已自动修正」。当前编辑中的那篇跳过，避免和编辑器里未保存的内容打架。
- 目前编辑中的那篇如果被外部移动且未修改，会重新读一遍（链接已经修好）。
- 这套是 TS 实现、走 `readNote / writeNote`（两端都能用），没有改桌面端的 Rust `apply_note_path_moves`。

## 图片索引（.mdynote/sync/images.json）

桌面端由 Rust `image_index.rs` 维护；安卓根是 SAF URI，Rust 那套 `std::fs` 用不了，所以新增
`core/imageIndex.ts` 用 TS 复刻同一套语义（格式完全一致：`{ version, update, images: [{ id, filename, path, references: [{ note, link }] }] }`），
走 `readWorkspaceFile / writeWorkspaceFile`（桌面和 SAF 都能用），内部用 Promise 链串行读改写，
避免并发互相覆盖。

- 插图（图库选完）→ `registerImage` 登记记录；
- 保存笔记 → 和桌面端保存时一样：按当前编辑器里的图片链接 `syncImageReferences`
  （用图片链接签名做去重，没变就不读写文件）；
- 重命名 / 移动笔记 → `remapImageNotePaths`（引用里的 note 路径换新，移动时连同 Rust 返回的 `links` 把 link 也换成新的相对链接）；
- 删除笔记（或目录）→ `removeImageNoteReferences` 删掉对应引用。
- 顶层 `update` 是 images.json 的版本时间（Unix 毫秒）：register / sync / remap / remove 只有内容实际变化时才写入并推进。桌面端 images.json 冲突按 `update` 取整份最新版本，自动丢弃冲突副本，不弹确认。
- **关于「复用监听逻辑」**：桌面端那套 `notify` 文件监听（`notebook-fs-changed`）依赖真实文件路径，
  安卓的根是 SAF URI，用不了；所以复用的是同一套「保存时更新引用 / 结构变化时同步」的触发点和同一份索引格式，
  而不是文件监听本身。外部同步进来的内容改动（没有任何本机保存动作）仍要等打开并保存那篇笔记才会刷新引用。

## 编辑态：光标自动停在键盘上方

进编辑态（或用键盘打字）时，如果**光标行被键盘/工具栏挡住**，滚最小的距离让它刚好露出来；
光标本来就在可视区里就**不动**。

- Android 10 走 `adjustResize`，键盘弹起后窗口自己缩（实测 `innerHeight` 704 → 429），
  所以**不改布局**（不加 padding、不做 transform），只做滚动。
- 安全区：底部 = `innerHeight - 编辑工具栏高度 - 12`（工具栏量 `.mobile-editor-toolbar` 的 `offsetHeight`），
  顶部 = 顶栏高度 + 12。
- 只滚最小距离：越过底部就 `scrollBy(光标底 - 底部安全线 + 8)`，越过顶部同理。**不做"固定停在上 1/3"**——
  那样点一下会把整段内容顶上去，用户明确要"尽量不动"。
- **输入法弹起后自己还会再滚一次**：它只把光标送到「键盘上方」，不知道我们底部压着 103px 的工具栏，
  这一下会把我们的修正顶回去（实测光标会停在 y=403，而底部安全线是 314，正好被工具栏盖住）。
  所以在进编辑态/视口变化后的 **0/60/160/320/640/1000ms 各复查一次**——`keepCaretVisible` 是幂等的，
  光标已经露着就什么都不做。
- 编辑中打字/移光标走同一套逻辑（`selectionUpdate` + rAF 合并）。

实测（R17，点最后一段 `2358`）：

```
8908 caret  caretTop=406 caretBottom=428 innerHeight=704 bottomLimit=589 → 不滚（本来就露着）
8982 vv-resize 704 → 429
8982 caret  caretBottom=428 > bottomLimit=314 → scrollBy(122)
9246 caret  caretTop=284 caretBottom=306              ← 刚好停在工具栏上方
```

## 选区手柄（WebView 77 时有时无）

**现象**：长按选中文字后，Android 通常会在选区两端画两个可拖的「水滴」手柄。R17 上表现是「时有时无」。
实测定位到真正的触发条件：**选区是不是「干净地重新选一个词」**。

| 操作 | 选区 | 手柄 |
| --- | --- | --- |
| 刚打开笔记（没有旧选区），长按 `123` | 只有 `123` | ✅ 两个水滴都有 |
| 先选中过 `try it.`，再去长按 `123` | 从 `try it.` 一直拉到 `123`（跨段落） | ❌ 没有 |

结论：**不是「标题下面接文本」的问题**，也不是我们的选择策略。是上一段选区还在时，长按会在旧选区上**续选**，
变成一个跨段落的大选区；WebView 77 只给「单个词/行内选区」画手柄，跨块选区不画。
用户「在标题下加几行再长按就正常」，正是因为新加的文本没有旧选区参与。

试过但**无效**、已回退：

1. 自己画可拖手柄：选区激活时，落在选区附近的 touch 会被 WebView 的选区机制吞掉，页面收不到
   `touchstart/touchmove`，拖不动。
2. 选区非空时显示「‹ 收 / 扩 › / 全选」按钮：能用但丑，用户不要。
3. 在编辑区 `touchstart` 里 `selection.removeAllRanges()`：清不掉——ProseMirror 会把 state 里的旧选区再写回 DOM。
4. 编辑态 touchstart 时 `setTextSelection(按下位置)`：实测对「续选」没改善。

**规避**：长按前先点一下目标位置（让选区塌缩成光标），再长按选词，就能拿到手柄。

## 手势

两条通道，别搞混：

**0）同一时间只允许一个抽屉**

```
drawer: 'none' | 'files' | 'outline'      // MobileApp 里的单一状态
```

- 不要再用 `leftOpen` / `rightOpen` 两个独立布尔量——那样左右能同时开着。
- 以后加新抽屉：往这个联合类型里加一项，并在 `MobileApp` 里挂一个 `SwipeDrawer`。
- 关着的抽屉要传 `blocked`（别的抽屉开着时为 true），否则它仍然会响应边缘手势，出现「两个一起滑出来」。

**1）浏览态的「任意位置横滑」**（`MobileApp` 里的 `bodySwipe` effect）

- 编辑区里任何地方左→右滑 = 打开文件目录，右→左滑 = 打开大纲，阈值 60px
- 只对浏览态生效：编辑态横拖是选字，不能被抢
- 起点落在表格里不处理——横向滑动留给表格自己滚
- 起点在屏幕边缘 30px 内也不处理，交给下面的跟手拖拽

**2）边缘跟手拖拽**（`SwipeDrawer`）

- 屏幕左右 **24px** 内起手；横向位移 > 纵向 1.2 倍才算抽屉手势
- 关闭态滑出 **60px** 开；打开态缩回「面板宽 - 60px」关；中间回弹
- 遮罩点击 / ✕ / 系统返回键都能关
- 用原生 `addEventListener(..., { passive: false })`：React 的 `touchmove` 是 passive 的，`preventDefault` 无效，不拦的话面板在走、页面也在滚

系统返回键：`MainActivity.kt` 打开了 Wry 的 `handleBackNavigation`，抽屉打开时前端压了一条 `history` 记录，返回 = 关抽屉，不是退出应用。

## 启动流程

冷启动的可见顺序必须是 **启动页 → 上次那篇笔记**，中间不能闪「打开笔记区」「文件目录」：

1. `index.html` 里那层静态启动页（React 还没加载时的兜底）——手机端的文案在 `main.tsx` 里改成「正在打开上次的笔记…」，说「打开笔记区」会让人以为要先选目录。
2. `MobileApp` 的 `booting` 闸门：`if (booting) return` 只画一张空白纸 + 一句提示，此时**不渲染顶栏、文件目录、选择目录页**。
3. 启动 effect 并行做三件事：`scan_notebook`（慢，2-4 秒）、读 `ui-state-mobile.json`、读上次那篇。上次的路径额外缓存在 `localStorage['mdynote:last-note']`，SAF 读 ui-state 要几轮 IO，不等它就能先开读笔记。
4. 笔记 setContent 完成后才 `setBooting(false)`，直接落到浏览态。

注意点：

- `openNote` 里 `setContent` 可能触发一次 `onUpdate`，所以 **dirty 要在 setContent 之后清**；否则每打开一篇就白写一次盘，还会把修改时间顶新、打乱「按修改时间」排序。
- 换区时要清掉 `localStorage` 里那份缓存，不然下次启动会去读旧库的路径。

## 编辑工具栏

只在**编辑态**出现，固定在键盘上方（`EditorToolbar.tsx`）。两行：

| 行 | 内容 |
| --- | --- |
| 1 | 段落类型（正文 / 标题 1-6）、字号、字色、高亮（都走底部颜色面板） |
| 2 | **B** 加粗、**I** 斜体、**S** 删除线、**•** 无序列表、**1.** 有序列表、**</>** 代码块、**图片** |

- 命令复用桌面端的扩展（`styledText` / `highlight` / StarterKit），写回 Markdown 的规则和桌面端一致。
- **图标统一从 `@ant-design/icons` import**（和桌面端同一套），不要再手搓「▸ ▾ ⋯ ✕ ☰」这类字符——渲染出来字重/基线都不一样，换字体还会跑偏。
- **不要用原生 `<select>` 做选项**：Android 上它渲染成系统样式的白框 + 三角，和工具栏风格完全不搭。统一用 `editor/AnchoredPicker.tsx`：触发器按钮 + 浮层，当前项高亮 + 勾选、点遮罩关闭。两种形态：
  - `variant: 'popup'`（默认）：贴着触发器上沿弹出，**默认只露出 6 行**（`visibleRows`，行高 38），超出的滚动看；高度同时夹到「触发器顶边到屏幕顶边」的剩余空间内，键盘弹着也不会被切。段落类型 7 项、字号 9 项都是露 6 行。
  - `variant: 'sheet'`：整宽底部面板 + 拖拽条，可滚动——适合**长列表**（代码块的语言有 39 种，贴按钮会被屏幕顶切掉）。
- 目前已接入：编辑工具栏的「段落类型」「字号」（popup）、代码块头部的「语言」（sheet）。
- 工具栏按钮调 `onCommand` → `runEditorCommand`：不在编辑态会先切过去再执行。
- **插入图片**优先调系统**图库**：`MainActivity` 在 `onWebViewCreate` 里注入 JS 桥
  `window.mdynoteAndroid.openGallery(id)`，内部发
  `ACTION_PICK + MediaStore.Images.Media.EXTERNAL_CONTENT_URI`（Android 10 上打开的是手机自带「图库」，
  不是文件管理器）；结果通过 `window.__mdynoteGalleryResult(id, uri|null)` 回调前端
  （`core/images.ts` 的 `pickNotebookImageAndroid`），再调 Rust 命令
  `save_notebook_image_from_uri_android` 把图片存进 `.img/<年>/<时间戳>-<哈希前6位>.<ext>` 并插入相对路径。
  - 为什么不用 `tauri-plugin-android-fs` 的 `pick_file`：它走 SAF（`ACTION_OPEN_DOCUMENT`）；
    `pick_visual_media`（Photo Picker）在 Android 10 上会退回 SAF，也不是图库。
  - `WryActivity` 自带 `launchActivityForResult(intent) { result -> }`，不需要引新插件；
    `onWebViewCreate(webView)` 是它的开放回调，用来拿 WebView 加 JS 接口。
  - 桥不存在（旧包/非 Android）退回原来那条 `pick_notebook_image_android`（SAF）。
  - **跨厂商链**（不要用 `resolveActivity` 预判——Android 11+ 的包可见性会让它返回 null，
    明明能开图库却被误判成没有）：
    1. Android 13+：`MediaStore.ACTION_PICK_IMAGES`（系统照片选择器，各厂商一致）；
    2. 否则 / 不可用：`ACTION_PICK` + `MediaStore.Images.Media.EXTERNAL_CONTENT_URI`
       （vivo / OPPO / 联想自带图库都认这个）；
    3. 都 `ActivityNotFoundException` 才退回 `ACTION_GET_CONTENT`（可能弹「图库 / 文件管理」选择）。
    直接 launch 捕异常逐个试。
- 键盘弹出时工具栏要跟着上移：**Android 10 及以下不能靠 IME inset 补 padding**（拿不到），`MainActivity` 里对 API < 30 走系统默认的 `adjustResize` + 不强制 edge-to-edge，窗口会真的缩小（见 `MainActivity.kt` 里的 `manualInsets` 分支）。

## 抽屉打开时挡住下层滚动（防滚动穿透）

抽屉内容滑到底后继续上滑，**不能**带着下层笔记一起滚（大纲、文件目录都一样）；打开抽屉也不能让笔记跳位置。

做法：`SwipeDrawer` 在 `open` 时挂 document 级 `touchmove`（`passive: false`）：

- 触摸落在**遮罩**上 → 直接 `preventDefault()`；
- 落在抽屉面板里 → 看滚动容器 `[data-drawer-body]` 是否已经到边（方向按 dy 判断），
  到边就 `preventDefault()`，没到边就放行让它自己滚；
- 横向移动（`|dx| > |dy|`）不拦，那是抽屉自己的拖动手势；
- 竖向移动 < 6px 不拦，轻点/点击不受影响。

**不要用 `overflow: hidden` 锁 document**：试过，WebView 会把 `scrollY` 重置成 0，
打开抽屉的瞬间笔记就跳回顶部（用户反馈「滑动打开左右栏，笔记内容会移动」）。

实测（长笔记滚到 300）：

| 操作 | 笔记 scrollY |
| --- | --- |
| 左缘/右缘滑开抽屉 | 300（不跳） |
| 抽屉滚到底再连滑 3 次 | 300（不动） |
| 关闭抽屉 | 300 |

## 文件目录：避免滑动误触

- **滚动时不把松手那一下当点击**：`NoteTree` 记录 `touchstart` 的 y，`touchmove` 竖向移动超过 10px 就把
  这次手势标成「滑动」，`onClickCapture` 里吞掉紧随其后的 `click`（否则会误开行菜单、甚至点到「移动」）。
- **列表一滚动就收起行菜单**：`NoteTree` 监听 `[data-drawer-body]` 的 scroll（整屏列表时监听 window），
  把「⋯」菜单、「移动到」列表、重命名输入框全部关掉——避免菜单停留在屏幕底部、被滑动结束的手势点到。
- 这两条都是防「翻到底继续上滑 → 误触把笔记移到别的文件夹」。

## 界面记忆

> **默认折叠**：文件目录和大纲现在默认只露出顶层。`ui-state-mobile.json` **只有一个版本（version 1）**，
> 不做版本迁移——老记录里的「全展开」需要主动清掉，用 `scripts/reset-mobile-ui-state.mjs`：
>
> ```bash
> node scripts/reset-mobile-ui-state.mjs            # 整份复原（只留 version + 空 outlineCollapsed）
> node scripts/reset-mobile-ui-state.mjs --keep     # 只清折叠记录，保留排序/上次笔记/光标/滚动
> ```
>
> Windows 下也可以 `scripts\reset-mobile-ui-state.bat`。脚本会先 `am force-stop` 再改文件。


**`<笔记区>/.mdynote/local/ui-state-mobile.json`**，只管移动端自己（`mobileUiState.ts`）：

```json
{
  "version": 1,
  "treeExpanded": ["论文/硕士期间", "..."],
  "outlineCollapsed": { "论文/某篇.md": ["h3-概览"] },
  "sortKey": "created",
  "sortOrder": "desc",
  "activePath": "0默认/某篇.md",
  "cursor": { "0默认/某篇.md": 180 },
  "scroll": { "0默认/某篇.md": 243 }
}
```

| 字段 | 含义 | 对应桌面端 |
| --- | --- | --- |
| `treeExpanded` | 文件目录**展开**的文件夹；缺省 / 空数组 = 全折叠（默认），有值才是展开的那些 | `treeExpanded` |
| `outlineCollapsed` | 每篇的大纲折叠项；没有这篇的记录 = 默认只露出顶层标题（id 规则见 `core/outlineTree.ts`） | `outlineCollapsed` |
| `sortKey` / `sortOrder` | 文件目录排序 | 同名字段 |
| `activePath` | 上次打开的那篇，**启动时直接恢复到这个浏览位置** | `activePath` |
| `cursor` | 每篇的光标位置（ProseMirror `selection.from`） | `cursor` |
| `scroll` | 每篇的滚动位置。手机上滚动的是整个文档，所以存 `window.scrollY` | `scroll`（桌面是内部容器 scrollTop） |

- **不要**去读写桌面端的 `ui-state.json`：那份还存着标签列表、面板宽度，手机用不上；而且手机整份重写会把不认识的字段丢掉。
- 光标/滚动在打开、切换、滚动时实时记进 ref，**2 秒合并写一次盘**；切笔记前还会把上一篇的位置补记一次。
- 恢复时机：`setContent` 之后 `setTextSelection`（按文档长度夹取）+ 双 rAF 再 `window.scrollTo`，等图片/表格布局完才滚。
- 落盘是 400ms 防抖（界面记忆）、2s 合并（光标/滚动）、5s 心跳（正文）、以及 `visibilitychange` / `pagehide` / 卸载时各补一次。

## 文件目录排序

两个维度分开选，不要再做成「名称 ↑、名称 ↓、创建时间 ↑……」六个平铺选项（太长）：

- 维度：创建时间 / 修改时间 / 名称（名称用 `localeCompare` 中文 + 数字自然序）
- 方向：升序 / 降序
- 时间用 Rust 扫描返回的毫秒时间戳
- 同一父节点下文件夹和笔记用同一个键排序，时间相同时按名称兜底
- 默认创建时间倒序，和桌面端一致；选择结果存进 `ui-state-mobile.json` 的 `sortKey` / `sortOrder`

UI 是 `SortMenu.tsx`：`SortTrigger`（按钮，显示当前排序）+ `SortSheet`（底部面板）。**面板必须挂在页面根节点**，不能放进抽屉——抽屉面板有 `transform` + `overflow: hidden`，放进去会被裁掉。

## 表格

手机上表格**按内容撑开 + 容器横向滚动**（`.mobile-editor .tableWrapper { overflow-x: auto }`，单元格 7.5–18em），不要改回 `width: 100%`——那会把所有列挤在一屏里，8 列的表格每列只剩几十像素。

浏览态下横滑表格是滚动；编辑态下拖动是选中，两者不冲突。表格宽度撑开后不会把页面撑宽（`.tableWrapper` 自己滚），所以 `document.scrollWidth` 应该始终等于视口宽度。

## 调试辅助

- **调试版自动常亮**：`MainActivity.kt` 对 debuggable 包加了 `FLAG_KEEP_SCREEN_ON`，真机调试时不会因为自动锁屏把安装和自动化脚本打断。正式包不加——不替用户改省电策略。
- 验证：应用在前台时 `adb shell dumpsys window | grep KEEP_SCREEN_ON`，窗口的 `fl=` 里应该能看到这一项。

## 老 WebView 兼容（Android 10 及更早）

真机坑：OPPO R17 是 Android 10，系统 WebView 停在 **77（2019 年）**，Play 商店在这台机器上还打不开，没法靠更新 WebView 解决。所以产物必须自己兼容：

| 层 | 措施 | 为什么 |
| --- | --- | --- |
| 语法 | `vite.config.ts` 的 `build.target: 'chrome77'` | 打包产物里的 `?.` / `??` 会让 WebView 77 直接 `SyntaxError` 白屏 |
| 运行时 | `src/polyfills.ts`（入口第一行 import） | `Object.hasOwn`（Chrome 93）、`Array.findLast`（97）、`at`（92）、`replaceAll`（85）、`structuredClone`（98）在旧内核里不存在 |
| CSS | `inset` 写成四边、flex `gap` 换成 margin / `@supports not (gap: 1px)` 兜底 | `inset` 要 Chrome 87、flex `gap` 要 Chrome 84 |
| 布局 | 窄屏（360dp）抽屉工具栏拆两行 | 搜索 + 排序 + 换区挤一行会把搜索框压扁 |

**新增依赖后要重新扫一遍**：`dist/assets/*.js` 里 grep `hasOwn|findLast|\.at\(|replaceAll|structuredClone`，有就补进 `polyfills.ts`。老内核不会报"缺少 polyfill"，只会在运行到那一行时抛异常。

已验证：iQOO Neo10（Android 16 / 新 WebView）、OPPO R17（Android 10 / WebView 77）。

## 和桌面端共享什么

共用：`src/editor/**`（编辑器扩展）、`src/core/images.ts`、`src/core/notebook.ts`（Tauri 命令封装）、`src/core/outlineTree.ts`（大纲树构建/折叠 id）、`src/styles.css` 里 `.mobile-editor` 之前的全局样式。

**不共用**：`src/App.tsx` 的桌面外壳、`src/shell/**`、`ui-state.json` 的记忆逻辑。

改 `core/` 或 `editor/` 时要同时想着两边；改 `styles.css` 时把移动端覆盖写在文件末尾的 `.mobile-editor` 作用域里，别动桌面规则。
