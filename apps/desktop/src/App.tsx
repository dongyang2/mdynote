import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { CSSProperties } from 'react'
import { Button, ConfigProvider, Dropdown, Image as AntImage, Input, Menu, Modal, message } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { EditorContent, useEditor } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import {
  BlockOutlined,
  BorderOutlined,
  CloseOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileTextOutlined,
  MinusOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import appIcon from './assets/app-icon.png'
import { desktopRole, windowFileKey } from './core/desktopWindow'
import { clientDisplayName } from './core/clientName'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  loadWindowSize,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  saveWindowSize,
} from './core/windowSize'
import { createExtensions } from './editor/extensions'
import { Toolbar } from './editor/Toolbar'
import { previewConflict, type ConflictPreview } from './core/diff'
import { SyncConflictModal } from './shell/SyncConflictModal'
import { useSyncCopies } from './shell/useSyncCopies'
import {
  buildTemplateFileName,
  TEMPLATE_DIR,
  templatePath,
  templateTitle,
  type NoteTemplate,
} from './core/templates'
import { shouldAdoptRemote } from './core/remoteSync'
import { installPerfMonitor } from './dev/perfMonitor'
import { blankAreaPosition } from './editor/blankArea'
import { mathPasteSlice } from './editor/mathPaste'
import type { ResolvedPos, Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { clearEditorContent, loadEditorJson, loadMarkdownContent } from './editor/content'
import { TableOverlay } from './editor/TableOverlay'
import {
  readEditorState,
  type EditorStateSnapshot,
  type HeadingInfo,
} from './editor/editorState'
import {
  toggleHighlightColor,
  toggleTextColor as toggleEditorTextColor,
  clearFormatting as clearEditorFormatting,
} from './editor/formatting'
import { Sidebar } from './shell/Sidebar'
import { FindBar } from './shell/FindBar'
import { GlobalSearchModal } from './shell/GlobalSearchModal'
import { Outline } from './shell/Outline'
import { StatusBar } from './shell/StatusBar'
import { SettingsModal } from './shell/SettingsModal'
import { TemplatePicker } from './shell/TemplatePicker'
import { useResizableWidth } from './shell/useResizableWidth'
import {
  buildTree,
  MOCK_ITEMS,
  type TreeSortKey,
  type TreeSortOrder,
  type WorkspaceItem,
} from './core/mockWorkspace'
import {
  shouldShowBootSplash,
  WELCOME_ITEM,
  WELCOME_PATH,
} from './core/welcome'
import { titleToFilename } from './core/title'
import { FOLDER_ID_FILE, newStableId } from './core/ids'
import { joinFrontmatter, splitFrontmatter, withFrontmatterId, withFrontmatterModified } from './core/frontmatter'
import {
  ancestorFolders,
  hasPathConflict,
  nextNotePath,
  parentFolderOf as parentFolder,
} from './core/treeMove'
import {
  createNoteFile,
  createNoteFolder,
  applyNotePathMoves,
  createNotebook,
  deleteNotebookEntry,
  exitApp,
  hashNoteText,
  isTauriRuntime,
  moveNotebookEntry,
  moveNotebookFolder,
  openNotebook as openNotebookFolder,
  pickFolder,
  listWorkspaceFiles,
  readNote,
  readNoteHash,
  readNoteModified,
  readWorkspaceFile,
  removeFolderIds,
  renameNotebookEntry,
  revealNotebookPath,
  scanNotebook,
  setExternalWatchFiles,
  startNotebookWatch,
  stopNotebookWatch,
  writeNote,
  writeWorkspaceFile,
  type MovedNoteLink,
  type NotebookData,
} from './core/notebook'
import {
  applyNoteContentHash,
  entryToItem,
  instantString,
  notebookItems,
  notebookItemsWithMeta,
  needsMetaWrite,
} from './core/notebookMapping'
import {
  computeStablePathMoves,
  noteMovePairs,
  remapUiStatePaths,
} from './core/pathMoves'
import {
  copyNotebookImage,
  fileToDataUrl,
  imageNameFromSrc,
  pickImageFileInBrowser,
  pickNotebookImage,
  renameNotebookImage,
  replaceImageLinkInMarkdown,
  resolveNotebookImage,
  saveNotebookImage,
  updateImageReferences,
} from './core/images'
import {
  emptyUiState,
  loadNotebookUiState,
  saveNotebookUiState,
  type NotebookUiState,
} from './core/uiState'
import {
  META_PATH,
  emptyMeta,
  loadNotebookMeta,
  normalizeInstant,
  saveNotebookMeta as persistMeta,
  touchMetaUpdate,
  updateMetaIfChanged,
  type NotebookMeta,
} from './core/meta'
import {
  buildMarkdownFile,
  externalTitleFor,
  fileNameOf,
  isMarkdownPath,
  isExternalMarkdownPath,
  isExternalPlainTextPath,
  isExternalTextPath,
  isSupportedTextFile,
  loadExternalTabsSession,
  openTextFile,
  prepareMarkdownFile,
  splitAbsoluteFile,
  readMarkdownFile,
  resolveExternalImage,
  takePendingOpenFiles,
  saveExternalTabsSession,
  writeMarkdownFile,
  type PreparedMarkdownFile,
} from './core/externalFile'
import { filterTreeItems } from './core/treeVisibility'
import { renderedPlainText } from './core/search'
import { findInDocument, selectFindMatch } from './editor/find'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import {
  loadNotebookSettings,
  loadSettings,
  normalizeSettings,
  saveNotebookSettings,
  saveSettings,
  type AppSettings,
} from './core/settings'
import {
  SHORTCUT_DEFINITIONS,
  shortcutsEqual,
  type ShortcutAction,
} from './core/shortcuts'

const NOTEBOOK_ROOT_KEY = 'mdynote.notebookRoot'
const LEGACY_NOTEBOOK_ROOT_KEY = 'mnote.notebookRoot'
/** ?welcome=1 强制预览欢迎页，跳过自动恢复上次笔记区。 */
function sameWatchRoot(left: string, right: string): boolean {
  const normalize = (value: string) =>
    value
      .replace(/^\\\\\?\\/, '')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase()
  return normalize(left) === normalize(right)
}

const FORCE_WELCOME = new URLSearchParams(window.location.search).get('welcome') === '1'

/** 客户端首次启动（还没选笔记区）展示欢迎页；纯 Web 原型仍用 mock 演示数据。 */
const ROLE = desktopRole()
const FILES_ONLY = ROLE === 'files'
const NOTEBOOK_ONLY = ROLE === 'notebook'
const START_IN_WELCOME = isTauriRuntime() || FORCE_WELCOME
const INITIAL_ITEMS: WorkspaceItem[] = FILES_ONLY ? [] : START_IN_WELCOME ? [WELCOME_ITEM] : MOCK_ITEMS
const INITIAL_PATH = FILES_ONLY ? '' : START_IN_WELCOME ? WELCOME_PATH : '随笔/第一篇.md'

function readSavedNotebookRoot(): string {
  try {
    return (
      localStorage.getItem(NOTEBOOK_ROOT_KEY) ??
      localStorage.getItem(LEGACY_NOTEBOOK_ROOT_KEY) ??
      ''
    )
  } catch {
    return ''
  }
}

const initialNotes: Record<string, string> = Object.fromEntries(
  INITIAL_ITEMS.filter((item) => item.kind === 'note').map((item) => [item.path, item.body ?? '']),
)

function isPlainTextPath(path: string): boolean {
  return path.toLowerCase().endsWith('.txt')
}

/** 用纯文本编辑器（textarea）打开：笔记区的 .txt，或独立打开的常见纯文本文件。 */
function isPlainEditorPath(path: string): boolean {
  return isPlainTextPath(path) || isExternalPlainTextPath(path)
}

function searchTextFor(path: string, body: string): string {
  if (path.toLowerCase().endsWith('.txt')) {
    return body.replace(/\s+/g, ' ').trim()
  }
  try {
    return renderedPlainText(body)
  } catch {
    return body
  }
}

function editorImageSources(editor: Editor): string[] {
  const sources: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image' && typeof node.attrs.src === 'string') {
      sources.push(node.attrs.src)
    }
  })
  return sources
}

interface TreeMoveRecord {
  from: string
  to: string
}

function uniqueChildPath(items: WorkspaceItem[], parent: string, name: string): string {
  const base = parent ? `${parent}/${name}` : name
  if (!items.some((item) => item.path === base)) return base
  const stem = name.replace(/\.[^.]+$/, '')
  const ext = name.slice(stem.length)
  for (let index = 2; index < 1000; index += 1) {
    const candidate = parent ? `${parent}/${stem} ${index}${ext}` : `${stem} ${index}${ext}`
    if (!items.some((item) => item.path === candidate)) return candidate
  }
  return `${base}.${Date.now()}`
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!isTauriRuntime()) return
    let disposed = false
    let unlisten: (() => void) | undefined
    const win = (() => {
      try {
        return getCurrentWindow()
      } catch {
        return null
      }
    })()
    if (!win) return
    const sync = () => {
      void win
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value)
        })
        .catch(() => undefined)
    }
    sync()
    void win
      .onResized(sync)
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  if (!isTauriRuntime()) return null

  return (
    <div className="window-controls">
      <button
        type="button"
        className="window-control"
        title="最小化"
        aria-label="最小化"
        onClick={() => void getCurrentWindow().minimize()}
      >
        <MinusOutlined />
      </button>
      <button
        type="button"
        className="window-control"
        title={maximized ? '还原' : '最大化'}
        aria-label={maximized ? '还原' : '最大化'}
        onClick={() => void getCurrentWindow().toggleMaximize()}
      >
        {maximized ? <BlockOutlined /> : <BorderOutlined />}
      </button>
      <button
        type="button"
        className="window-control close"
        title="关闭"
        aria-label="关闭"
        onClick={() => void getCurrentWindow().close()}
      >
        <CloseOutlined />
      </button>
    </div>
  )
}

async function captureWindowSize(): Promise<void> {
  try {
    const win = getCurrentWindow()
    if (!(await win.isVisible())) return
    if ((await win.isMaximized()) || (await win.isMinimized())) return
    const [size, position, scale] = await Promise.all([
      win.innerSize(),
      win.outerPosition(),
      win.scaleFactor(),
    ])
    const logicalSize = size.toLogical(scale)
    const logicalPosition = position.toLogical(scale)
    // 启动隐藏阶段/最小化瞬间可能读到 0，不要把它抬成最小尺寸覆盖掉用户记录。
    if (
      logicalSize.width < MIN_WINDOW_WIDTH ||
      logicalSize.height < MIN_WINDOW_HEIGHT
    ) {
      return
    }
    saveWindowSize({
      width: logicalSize.width,
      height: logicalSize.height,
      x: logicalPosition.x,
      y: logicalPosition.y,
    })
  } catch {
    // 非 Tauri 环境或窗口已销毁：忽略。
  }
}

function BootSplash() {
  return (
    <div className="boot-splash" role="status" aria-live="polite">
      <div className="boot-splash-spinner" aria-hidden="true" />
      <div className="boot-splash-brand">mdynote</div>
      <div className="boot-splash-hint">{FILES_ONLY ? '正在打开文件…' : '正在打开笔记区…'}</div>
    </div>
  )
}

/** 标签拖拽：移动超过这个距离，且按住超过 TAB_DRAG_HOLD_MS 毫秒，才算开始拖拽。 */
const TAB_DRAG_DISTANCE = 8
/** 按住超过这个时间才允许进入拖拽，避免"想单击却因为手抖/微动被判成拖拽"。 */
const TAB_DRAG_HOLD_MS = 150

export default function App() {
  const [items, setItems] = useState<WorkspaceItem[]>(INITIAL_ITEMS)
  const [openPaths, setOpenPaths] = useState<string[]>(INITIAL_PATH ? [INITIAL_PATH] : [])
  const [draggedTab, setDraggedTab] = useState<string | null>(null)
  const pointerDragRef = useRef<{
    path: string
    startX: number
    startY: number
    startedAt: number
    active: boolean
  } | null>(null)
  const suppressTabClickRef = useRef(false)
  const [dropTarget, setDropTarget] = useState<{
    path: string
    side: 'before' | 'after'
  } | null>(null)
  const [activePath, setActivePath] = useState(INITIAL_PATH)
  // 有上次笔记区时先盖启动页，等恢复完成再露出界面，避免欢迎页闪一下。
  const [booting, setBooting] = useState(() =>
    FILES_ONLY || shouldShowBootSplash({
      isTauri: isTauriRuntime(),
      forceWelcome: FORCE_WELCOME,
      savedRoot: readSavedNotebookRoot(),
    }),
  )
  // reveal.ts 正常会先收掉启动窗；这里保留兜底，防止入口模块没执行。
  useEffect(() => {
    if (!isTauriRuntime()) return
    let cancelled = false
    let attempts = 0
    let timer = 0

    const retry = () => {
      attempts += 1
      if (!cancelled && attempts < 200) {
        timer = window.setTimeout(tryShow, 50)
      }
    }

    const savedSize = loadWindowSize()
    const revealArgs = savedSize
      ? {
          width: savedSize.width,
          height: savedSize.height,
          ...(savedSize.x !== undefined && savedSize.y !== undefined
            ? { x: savedSize.x, y: savedSize.y }
            : {}),
        }
      : {}

    const tryShow = () => {
      if (cancelled) return
      void invoke('reveal_main', revealArgs).catch(retry)
    }

    tryShow()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  const [preview, setPreview] = useState('')
  const [cursorState, setCursorState] = useState<EditorStateSnapshot | null>(null)
  // 大纲标题和它所属的笔记路径绑定，切换标签时先传空标题，避免用上一篇的标题
  // 初始化/覆盖当前笔记的大纲折叠记录。
  const [outlineHeadings, setOutlineHeadings] = useState<{
    path: string
    headings: HeadingInfo[]
  }>({ path: '', headings: [] })
  const [showPreview, setShowPreview] = useState(
    () => new URLSearchParams(window.location.search).get('preview') === '1',
  )
  const showPreviewRef = useRef(showPreview)
  showPreviewRef.current = showPreview

  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings()
    const params = new URLSearchParams(window.location.search)
    const patch: Partial<AppSettings> = {}
    if (params.get('header') === '0') patch.showAppHeader = false
    if (params.get('tabmode') === 'single') patch.tabMode = 'single'
    return normalizeSettings({ ...loaded, ...patch })
  })
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const settingsParam = new URLSearchParams(window.location.search).get('settings')
  const [settingsOpen, setSettingsOpen] = useState(() => settingsParam !== null)
  const [templateMode, setTemplateMode] = useState<'new' | 'insert' | null>(null)
  const [templateFolder, setTemplateFolder] = useState('')
  const [templateList, setTemplateList] = useState<NoteTemplate[]>([])
  const [templateLoading, setTemplateLoading] = useState(false)
  const [sortKey, setSortKey] = useState<TreeSortKey>('created')
  const [sortOrder, setSortOrder] = useState<TreeSortOrder>('desc')
  const [outlineVisible, setOutlineVisible] = useState(true)
  const [outlineArmed, setOutlineArmed] = useState(false)
  const [findOpen, setFindOpen] = useState(
    () => new URLSearchParams(window.location.search).get('find') === '1',
  )
  const [globalSearchOpen, setGlobalSearchOpen] = useState(
    () => new URLSearchParams(window.location.search).get('search') === '1',
  )
  const [notebookRoot, setNotebookRoot] = useState('')
  const [notebookName, setNotebookName] = useState('')
  const [externalSessionAtStart] = useState(() => loadExternalTabsSession(FILES_ONLY))
  const [externalTabPaths, setExternalTabPaths] = useState<string[]>(
    externalSessionAtStart.paths,
  )
  const hasExternalTabs = externalTabPaths.length > 0
  const externalSessionReadyRef = useRef(
    externalSessionAtStart.paths.length === 0,
  )
  const [newNotebookOpen, setNewNotebookOpen] = useState(false)
  const [newNotebookName, setNewNotebookName] = useState('')
  const [renameRequest, setRenameRequest] = useState<{
    path: string
    nonce: number
  } | null>(null)
  const renameNonceRef = useRef(0)
  const [moveHistory, setMoveHistory] = useState<TreeMoveRecord[]>([])
  const moveHistoryRef = useRef<TreeMoveRecord[]>([])
  const [notebookBusy, setNotebookBusy] = useState(false)
  const [imageMenu, setImageMenu] = useState<{
    x: number
    y: number
    src: string
    pos: number
  } | null>(null)
  const [imageRename, setImageRename] = useState<{
    src: string
    draft: string
    ext: string
  } | null>(null)
  const [imageRenameBusy, setImageRenameBusy] = useState(false)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [treeExpandedKeys, setTreeExpandedKeys] = useState<string[]>(() =>
    INITIAL_ITEMS.filter((item) => item.kind === 'folder').map((item) => item.path),
  )
  const [outlineCollapsed, setOutlineCollapsed] = useState<Record<string, string[]>>({})
  // 大纲折叠只改内存；ui-state 在切标签/关客户端时统一保存。
  const outlineCollapsedRef = useRef(outlineCollapsed)
  outlineCollapsedRef.current = outlineCollapsed
  const scrollRef = useRef<HTMLDivElement>(null)
  const plainTextareaRef = useRef<HTMLTextAreaElement>(null)
  const plainTextRef = useRef('')
  const [plainText, setPlainText] = useState('')
  const [plainSelection, setPlainSelection] = useState(0)
  const userInteractedRef = useRef(false)
  const frontmatterRef = useRef<Record<string, Record<string, unknown>>>({})
  const notebookLoadTokenRef = useRef(0)
  const deletingPathRef = useRef('')
  const movingPathRef = useRef('')
  moveHistoryRef.current = moveHistory
  const cursorByPathRef = useRef<Record<string, number>>({})
  /** 切换/恢复内容期间为 true：这时的选区变化是加载过程产生的，不能当成用户光标保存。 */
  const silentCursorRef = useRef(false)
  /** 每次打开笔记自增；异步读完文件后如果已经不是最新请求，就丢弃这次切换。 */
  const openRequestRef = useRef(0)
  const scrollByPathRef = useRef<Record<string, number>>({})
  const [scrollTick, setScrollTick] = useState(0)
  const searchTextRef = useRef<Record<string, string>>({})
  const metaRef = useRef<NotebookMeta>(emptyMeta())
  const uiStateReadyRef = useRef(false)
  /** 关窗时用最新快照保存，避免用到旧闭包。 */
  const uiSnapshotRef = useRef<() => NotebookUiState>(() => emptyUiState())

  const sidebarResize = useResizableWidth({
    initial: 239,
    min: 64,
    max: 420,
    direction: 'right',
  })
  const outlineResize = useResizableWidth({
    initial: 173,
    min: 64,
    max: 460,
    direction: 'left',
  })

  useEffect(() => {
    const markInteracted = () => {
      userInteractedRef.current = true
    }
    window.addEventListener('pointerdown', markInteracted, true)
    window.addEventListener('keydown', markInteracted, true)
    return () => {
      window.removeEventListener('pointerdown', markInteracted, true)
      window.removeEventListener('keydown', markInteracted, true)
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const narrow = params.get('narrow')
    if (narrow === '1') {
      sidebarResize.setWidth(120)
      outlineResize.setWidth(100)
    } else if (narrow === '2') {
      sidebarResize.setWidth(64)
      outlineResize.setWidth(64)
    }
  }, [outlineResize.setWidth, sidebarResize.setWidth])

  const activeRef = useRef(INITIAL_PATH)
  const notesRef = useRef<Record<string, string>>(initialNotes)
  const notebookRootRef = useRef('')
  const itemsRef = useRef<WorkspaceItem[]>(INITIAL_ITEMS)
  /** 正文有未序列化/未写盘的改动。按键路径上只置位，不做全量 Markdown 序列化。 */
  const dirtyRef = useRef(false)
  /** TXT 编辑器的脏标记（textarea 没有 ProseMirror 事务）。 */
  const plainDirtyRef = useRef(false)
  /** 文件监听同步：同一时间只跑一次，期间新事件排队；有未保存修改时延后。 */
  const fsSyncInFlightRef = useRef(false)
  const fsSyncPendingRef = useRef(false)
  const fsSyncWarnedRef = useRef(false)
  const fsSyncRef = useRef<() => Promise<void>>(async () => undefined)
  const applyNotebookRef = useRef<
    (data: NotebookData, options?: { silent?: boolean }) => Promise<void>
  >(async () => undefined)
  const [fsSyncWaiting, setFsSyncWaiting] = useState(false)
  /** 每篇笔记最后一次本地编辑的时间，用来判断"是否闲置超过 10 分钟"。 */
  const lastEditAtRef = useRef<Record<string, number>>({})
  /** 远端变化提示去重：path -> 已提示过的签名。 */
  const remoteNoticeRef = useRef<Record<string, string>>({})
  const remoteCheckingRef = useRef(false)
  const remoteCheckRef = useRef<() => Promise<void>>(async () => {})
  /** 外部打开文件的磁盘对账（监听 / 聚焦 / 轮询兜底）。 */
  const externalCheckRef = useRef<() => Promise<void>>(async () => {})
  const openPathsRef = useRef<string[]>([])
  /** meta.yaml 有只更新了内存、还没落盘的改动。 */
  const metaDirtyRef = useRef(false)
  /** 打开过的笔记的 ProseMirror JSON 缓存：切回时避免重新解析 Markdown。 */
  const docJsonRef = useRef<Record<string, { body: string; json: unknown }>>({})
  /** 每篇笔记最后一次已知的磁盘 mtime（快速判断用）。 */
  const fileMtimeRef = useRef<Record<string, number>>({})
  /** 每篇笔记最后一次已知的磁盘内容哈希（真正判定内容是否被改过）。 */
  const fileHashRef = useRef<Record<string, string>>({})
  /** 外部文件被外部删除但标签还开着：不提示；自动保存不重建，手动保存才在原路径重建。 */
  const externalMissingRef = useRef<Record<string, boolean>>({})
  /** 正在等待用户处理的保存冲突（同一时间只处理一个）。 */
  const conflictPathRef = useRef('')
  const editing = () => !!(dirtyRef.current || plainDirtyRef.current || conflictPathRef.current)
  const syncCopies = useSyncCopies(editing)
  const saveNotebookMeta = async (root: string, meta: NotebookMeta) => {
    // 「稍后处理」或读取失败时，不能让自动规范化覆盖尚未选择的版本。
    if (syncCopies.blocked(root, META_PATH)) return
    await persistMeta(root, meta)
  }
  const [saveConflict, setSaveConflict] = useState<{
    path: string
    /** 我的版本（含 frontmatter，可直接写盘） */
    body: string
    /** 磁盘版本（去掉 frontmatter 的正文） */
    diskBody: string
    /** 外部独立文件：磁盘上的完整内容（另存副本用） */
    diskRaw?: string
    diff: ConflictPreview | null
  } | null>(null)
  /** meta.yaml 的低频自动保存间隔：3 小时（远端 Syncthing 不用等手动保存）。 */
  const META_AUTOSAVE_INTERVAL = 3 * 60 * 60 * 1000
  const autosaveTimerRef = useRef<number | null>(null)
  const saveCurrentRef = useRef<(silent?: boolean) => Promise<void>>(async () => {})
  const previewFrameRef = useRef(0)
  const editorRef = useRef<Editor | null>(null)
  const imageHandlerRef = useRef<(files: File[], position?: number) => Promise<void>>(
    async () => {},
  )
  const resolveImageSrcRef = useRef<(src: string) => string>((src) => src)
  const imageContextMenuRef = useRef<
    (payload: { src: string; pos: number; event: MouseEvent }) => void
  >(() => {})
  const imageDoubleClickRef = useRef<
    (payload: { src: string; pos: number; event: MouseEvent }) => void
  >(() => {})
  const imageRefsSignatureRef = useRef<Record<string, string>>({})
  const externalPreparedRef = useRef<Record<string, PreparedMarkdownFile>>({})
  const externalTitleRef = useRef<Record<string, string>>({})
  const externalTabPathsRef = useRef<string[]>(externalTabPaths)
  externalTabPathsRef.current = externalTabPaths
  notebookRootRef.current = notebookRoot
  openPathsRef.current = openPaths
  resolveImageSrcRef.current = (src) =>
    isExternalMarkdownPath(activeRef.current)
      ? resolveExternalImage(src, activeRef.current)
      : resolveNotebookImage(src, notebookRootRef.current, activeRef.current)

  const editor = useEditor({
    extensions: createExtensions({
      resolveImageSrc: (src) => resolveImageSrcRef.current(src),
      onImageFiles: (files, position) => {
        void imageHandlerRef.current(files, position)
      },
      onImageContextMenu: (payload) => imageContextMenuRef.current(payload),
      onImageDoubleClick: (payload) => imageDoubleClickRef.current(payload),
    }),
    content: notesRef.current[INITIAL_PATH] ?? '',
    contentType: 'markdown',
    autofocus: false,
    editorProps: {
      attributes: {
        class: 'mdynote-prosemirror',
        spellcheck: 'false',
      },
      // 粘贴纯文本里的 $...$ / $$...$$ / \(...\) / \[...\] 时转成公式节点
      clipboardTextParser: (text: string, $context: ResolvedPos): Slice | null =>
        mathPasteSlice(text, $context),
      handleDOMEvents: {
        paste: (view: EditorView, event: Event) => {
          const clipboard = (event as ClipboardEvent).clipboardData
          if (!clipboard) return false
          const text = clipboard.getData('text/plain')
          if (!text.trim()) return false
          const slice = mathPasteSlice(text, view.state.selection.$from)
          if (!slice) return false
          event.preventDefault()
          view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
          return true
        },
      },
    },
    onUpdate: () => {
      // 程序性加载内容（切标签、采用远端版本）不算本地编辑：
      // 既不能置脏触发自动保存，也不能刷新"最后编辑时间"（否则永远不满足闲置条件）。
      if (silentCursorRef.current) return
      // 序列化 Markdown 很贵（大笔记 ~2.5ms/次），按键路径上只记脏标记：
      // 真正需要正文时再从 editor 取（保存、切标签都会现取）。
      dirtyRef.current = true
      if (activeRef.current) lastEditAtRef.current[activeRef.current] = Date.now()
      if (showPreviewRef.current && !previewFrameRef.current) {
        previewFrameRef.current = window.requestAnimationFrame(() => {
          previewFrameRef.current = 0
          if (!editorRef.current?.isDestroyed) {
            setPreview(editorRef.current?.getMarkdown() ?? '')
          }
        })
      }
      // 防抖自动保存：以前靠 preview 变化驱动，预览关着时根本不触发。
      if (
        activeRef.current &&
        (notebookRootRef.current || isExternalTextPath(activeRef.current))
      ) {
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = window.setTimeout(() => {
          autosaveTimerRef.current = null
          if (dirtyRef.current) void saveCurrentRef.current(true)
        }, 900)
      }
    },
    onFocus: () => {
      if (userInteractedRef.current) setOutlineArmed(true)
    },
  } as never)

  editorRef.current = editor
  // 仅开发模式：暴露编辑器实例，方便远程调试/端到端检查（生产构建会被移除）
  if (import.meta.env.DEV) {
    const debugWindow = window as unknown as {
      __editor?: typeof editor
      __cursorDebug?: {
        cursor: typeof cursorByPathRef
        scroll: typeof scrollByPathRef
        active: typeof activeRef
      }
    }
    debugWindow.__editor = editor
    const devWindow = window as unknown as Record<string, unknown>
    devWindow.__remoteCheck = () => remoteCheckRef.current()
    devWindow.__externalCheck = () => externalCheckRef.current()
    devWindow.__remoteDebug = () => ({
      paths: openPathsRef.current,
      active: activeRef.current,
      mtime: { ...fileMtimeRef.current },
      hash: { ...fileHashRef.current },
      edit: { ...lastEditAtRef.current },
      notices: { ...remoteNoticeRef.current },
      runs: (devWindow.__remoteRuns as number) ?? 0,
      lastError: devWindow.__remoteLastError ?? null,
    })
    if (editor) installPerfMonitor(editor)
    debugWindow.__cursorDebug = {
      cursor: cursorByPathRef,
      scroll: scrollByPathRef,
      active: activeRef,
    }
  }

  imageContextMenuRef.current = ({ src, pos, event }) => {
    // 独立文件没有笔记区根目录，复制/重命名图片的索引操作不适用。
    if (isExternalMarkdownPath(activeRef.current)) return
    editorRef.current?.chain().setNodeSelection(pos).run()
    setImageMenu({ x: event.clientX, y: event.clientY, src, pos })
  }

  imageDoubleClickRef.current = ({ src }) => setImagePreview(src)

  imageHandlerRef.current = async (files, position) => {
    const target = editorRef.current
    if (!target || target.isDestroyed) return
    if (isExternalMarkdownPath(activeRef.current)) {
      message.info('独立文件暂不支持插入图片，已有图片会正常显示')
      return
    }
    const root = notebookRootRef.current
    const notePath = activeRef.current
    const nodes: Array<{ type: 'image'; attrs: { src: string; alt: string } }> = []
    for (const file of files) {
      try {
        const src =
          root && notePath && isTauriRuntime()
            ? (await saveNotebookImage(root, notePath, file)).path
            : await fileToDataUrl(file)
        nodes.push({ type: 'image', attrs: { src, alt: '' } })
      } catch (error) {
        message.error(`插入图片失败：${String((error as Error)?.message ?? error)}`)
      }
    }
    if (nodes.length === 0) return
    // 保存图片期间可能切换了笔记；切走后不要再往新笔记里插旧路径。
    if (activeRef.current !== notePath || notebookRootRef.current !== root) return
    const chain = target.chain().focus()
    if (typeof position === 'number' && Number.isFinite(position)) {
      const pos = Math.min(Math.max(1, position), target.state.doc.content.size)
      chain.insertContentAt(pos, nodes)
    } else {
      chain.insertContent(nodes)
    }
    chain.run()
  }

  useEffect(() => {
    if (!editor) return
    setPreview(editor.getMarkdown())
  }, [editor])

  useEffect(() => {
    setImageMenu(null)
    setImageRename(null)
    setImagePreview(null)
  }, [activePath])

  useEffect(() => {
    if (!editor) return
    let frame = 0
    // 一帧内多次 transaction 合并成一次统计 + 一次渲染。
    const update = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (editor.isDestroyed) return
        const snapshot = readEditorState(editor)
        setCursorState(snapshot)
        setOutlineHeadings({
          path: activeRef.current,
          headings: snapshot.headings,
        })
      })
    }
    update()
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [editor])

  // 原型演示用：?table=1 定位表格，?outline=1 定位到「列表」章节
  useEffect(() => {
    if (!editor) return
    let mathTimer: number | undefined
    let editTimer: number | undefined
    let menuTimer: number | undefined
    const params = new URLSearchParams(window.location.search)
    if (params.get('table') === '1') {
      const cell = editor.view.dom.querySelector('table td, table th') as HTMLElement | null
      if (cell) {
        const position = editor.view.posAtDOM(cell, 0)
        editor.chain().focus().setTextSelection(position + 1).scrollIntoView().run()
        cell.closest('table')?.scrollIntoView({ block: 'center' })
      }
    }
    if (params.get('math') === '1') {
      mathTimer = window.setTimeout(() => {
        const mathNode = editor.view.dom.querySelector(
          '.math-node, .tiptap-mathematics-render',
        )
        mathNode?.scrollIntoView({ block: 'center' })
      }, 300)
    }
    if (params.get('menu') === '1') {
      menuTimer = window.setTimeout(() => {
        const brand = document.querySelector<HTMLElement>('.brand')
        brand?.click()
      }, 400)
    }
    if (params.get('math') === 'insert') {
      editTimer = window.setTimeout(() => {
        editor
          .chain()
          .focus()
          .insertContent({ type: 'inlineMath', attrs: { latex: '' } })
          .run()
      }, 500)
    }
    if (params.get('math') === 'edit') {
      editTimer = window.setTimeout(() => {
        const render = editor.view.dom.querySelector<HTMLElement>('.math-render')
        render?.click()
      }, 500)
    }
    if (params.get('tabs') === '1') {
      setOpenPaths(
        MOCK_ITEMS.filter((item) => item.kind === 'note').map((item) => item.path),
      )
    }
    if (params.get('outline') === '1') {
      let target = -1
      editor.state.doc.descendants((node, position) => {
        if (target < 0 && node.type.name === 'paragraph' && node.textContent.includes('第一项')) {
          target = position
        }
      })
      if (target >= 0) {
        editor.chain().focus().setTextSelection(target + 1).scrollIntoView().run()
      }
    }

    return () => {
      if (mathTimer) window.clearTimeout(mathTimer)
      if (editTimer) window.clearTimeout(editTimer)
      if (menuTimer) window.clearTimeout(menuTimer)
    }
  }, [editor])

  const writeExternalBody = (path: string, body: string) => {
    // 独立打开的纯文本（txt/json/xml…）原样写回，不拼 frontmatter
    if (isExternalPlainTextPath(path)) return writeMarkdownFile(path, body)
    const prepared = externalPreparedRef.current[path]
    const content = prepared ? buildMarkdownFile(prepared, body) : body
    return writeMarkdownFile(path, content)
  }

  /**
   * 更新搜索用纯文本。大笔记的 Markdown → 纯文本要几百毫秒，
   * 切标签/保存时不能同步做，改为先删缓存、空闲时再补。
   */
  const updateSearchText = (path: string, body: string) => {
    if (body.length >= 20000) {
      // 大笔记的 Markdown → 纯文本要几百毫秒；先删缓存，等全局搜索真正用到时再算
      delete searchTextRef.current[path]
      return
    }
    searchTextRef.current[path] = searchTextFor(path, body)
  }

  /** 立刻把当前编辑器的光标/滚动记到内存（不写盘；由统一的 ui-state 防抖落盘）。 */
  const recordCurrentCursor = () => {
    const path = activeRef.current
    if (!path) return
    if (isPlainEditorPath(path)) {
      cursorByPathRef.current[path] =
        plainTextareaRef.current?.selectionStart ?? cursorByPathRef.current[path] ?? 0
      scrollByPathRef.current[path] = plainTextareaRef.current?.scrollTop ?? 0
      return
    }
    const instance = editorRef.current
    if (!instance) return
    cursorByPathRef.current[path] = instance.state.selection.from
    if (scrollRef.current) scrollByPathRef.current[path] = scrollRef.current.scrollTop
  }

  // 只保留当前标签的不可变文档。直接比较编辑器状态，避免 Markdown 往返格式化
  // （换行、表格、frontmatter）让未编辑或撤销后的文件看起来像被修改过。
  const savedDoc = useRef<Editor['state']['doc'] | null>(null)
  const savedText = useRef('')
  const unchanged = (plain: boolean) => plain
    ? plainTextRef.current === savedText.current
    : !!savedDoc.current && !!editorRef.current?.state.doc.eq(savedDoc.current)

  const withSilentCursor = (action: () => void) => {
    silentCursorRef.current = true
    try {
      action()
      savedDoc.current = editorRef.current?.state.doc ?? null
    } finally {
      silentCursorRef.current = false
    }
  }

  const recordFileStamp = useCallback(async (root: string, path: string) => {
    const [mtime, hash] = await Promise.all([
      readNoteModified(root, path).catch(() => 0),
      readNoteHash(root, path).catch(() => ''),
    ])
    if (mtime) fileMtimeRef.current[path] = mtime
    if (hash) fileHashRef.current[path] = hash
  }, [])

  const cacheExternalFile = (path: string, raw: string) => {
    if (isExternalPlainTextPath(path)) {
      notesRef.current[path] = raw
      frontmatterRef.current[path] = {}
      externalTitleRef.current[path] = externalTitleFor(path, {})
      searchTextRef.current[path] = searchTextFor(path, raw)
      return
    }
    const prepared = prepareMarkdownFile(raw)
    externalPreparedRef.current[path] = prepared
    externalTitleRef.current[path] = externalTitleFor(path, prepared.data)
    notesRef.current[path] = prepared.body
    frontmatterRef.current[path] = prepared.data
    searchTextRef.current[path] = searchTextFor(path, prepared.body)
  }

  /** 外部文件的磁盘 mtime + 内容哈希（文件在笔记区外的绝对路径）。 */
  const readExternalStamp = async (
    path: string,
  ): Promise<{ mtime: number; hash: string }> => {
    const parts = splitAbsoluteFile(path)
    if (!parts) return { mtime: 0, hash: '' }
    const [mtime, hash] = await Promise.all([
      readNoteModified(parts.dir, parts.name).catch(() => 0),
      readNoteHash(parts.dir, parts.name).catch(() => ''),
    ])
    return { mtime, hash }
  }

  const recordExternalStamp = async (path: string) => {
    const stamp = await readExternalStamp(path)
    if (stamp.mtime) fileMtimeRef.current[path] = stamp.mtime
    if (stamp.hash) fileHashRef.current[path] = stamp.hash
  }

  /**
   * 读外部文件的磁盘状态并和基准比较。changed=true 表示内容确实被外部改过；
   * 只有 mtime 变而 hash 没变时顺手更新基准。
   */
  const readExternalChange = async (
    path: string,
  ): Promise<{ changed: boolean; stamp: { mtime: number; hash: string }; raw: string | null }> => {
    const stamp = await readExternalStamp(path)
    const base = fileMtimeRef.current[path]
    if (!base || !stamp.mtime || stamp.mtime === base) {
      return { changed: false, stamp, raw: null }
    }
    if (fileHashRef.current[path] && stamp.hash === fileHashRef.current[path]) {
      fileMtimeRef.current[path] = stamp.mtime
      return { changed: false, stamp, raw: null }
    }
    const raw = await readMarkdownFile(path).catch(() => null)
    if (raw === null) return { changed: false, stamp, raw: null }
    return { changed: true, stamp, raw }
  }

  /**
   * 外部文件：把磁盘版本装进缓存（活动标签同时静默装进编辑器）。
   * 优先采用磁盘文件时用，不提醒。
   */
  const adoptExternalDisk = (
    path: string,
    raw: string,
    stamp: { mtime: number; hash: string },
  ) => {
    cacheExternalFile(path, raw)
    delete docJsonRef.current[path]
    delete externalMissingRef.current[path]
    if (stamp.mtime) fileMtimeRef.current[path] = stamp.mtime
    if (stamp.hash) fileHashRef.current[path] = stamp.hash
    if (path !== activeRef.current) return
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    const body = notesRef.current[path] ?? ''
    if (isPlainEditorPath(path)) {
      const selection = plainTextareaRef.current?.selectionStart ?? 0
      savedText.current = plainTextRef.current = body
      setPlainText(body)
      setPlainSelection(Math.min(selection, body.length))
    } else if (editorRef.current) {
      const instance = editorRef.current
      const cursor = instance.state.selection.from
      withSilentCursor(() => {
        loadMarkdownContent(instance, body)
        instance.commands.setTextSelection(
          Math.min(Math.max(1, cursor), instance.state.doc.content.size),
        )
      })
      docJsonRef.current[path] = { body, json: instance.getJSON() }
    }
    dirtyRef.current = false
    plainDirtyRef.current = false
    if (!isPlainEditorPath(path) && showPreviewRef.current) setPreview(body)
  }

  /**
   * 外部文件触发冲突：复用笔记区的冲突框（4 个选项）。
   * localBody 是正文（Markdown 的 body 或纯文本全文）；diskRaw 是磁盘完整内容。
   */
  const openExternalConflict = (path: string, localBody: string, diskRaw: string) => {
    const plain = isExternalPlainTextPath(path)
    const prepared = externalPreparedRef.current[path]
    const localRaw = plain
      ? localBody
      : prepared
        ? buildMarkdownFile(prepared, localBody)
        : localBody
    const diskBody = plain ? diskRaw : splitFrontmatter(diskRaw).body
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    conflictPathRef.current = path
    setSaveConflict({
      path,
      body: localRaw,
      diskBody,
      diskRaw,
      diff: previewConflict(localBody, diskBody),
    })
  }

  /**
   * 保存外部文件前检查磁盘：脏 → 弹冲突框不覆盖；干净（如手动 Ctrl+S）→ 采用磁盘；否则照常写。
   */
  const checkExternalBeforeSave = async (
    path: string,
    localBody: string,
    silent: boolean,
  ): Promise<'write' | 'handled'> => {
    if (conflictPathRef.current) return 'handled'
    const change = await readExternalChange(path)
    if (!change.stamp.mtime) {
      // 文件被外部删除：不提示。自动保存不重建，只有手动保存才在原路径重建。
      externalMissingRef.current[path] = true
      return silent ? 'handled' : 'write'
    }
    if (externalMissingRef.current[path]) delete externalMissingRef.current[path]
    if (!change.changed) return 'write'
    const plain = isExternalPlainTextPath(path)
    const dirty =
      path === activeRef.current
        ? plain
          ? plainDirtyRef.current
          : dirtyRef.current
        : false
    if (dirty) {
      openExternalConflict(path, localBody, change.raw ?? '')
      return 'handled'
    }
    adoptExternalDisk(path, change.raw ?? '', change.stamp)
    return 'handled'
  }

  /** 切走外部标签时落盘：写前检查磁盘，被外部改过就弹冲突框（不覆盖）。 */
  const persistExternalOnSwitch = async (path: string, body: string) => {
    if (conflictPathRef.current) return
    const change = await readExternalChange(path)
    if (!change.stamp.mtime) {
      // 文件被外部删除：切走不重建，内容留在内存里；关掉标签就丢弃。
      externalMissingRef.current[path] = true
      return
    }
    if (externalMissingRef.current[path]) delete externalMissingRef.current[path]
    if (change.changed) {
      openExternalConflict(path, body, change.raw ?? '')
      return
    }
    await writeExternalBody(path, body)
    await recordExternalStamp(path)
  }

  /**
   * 外部打开文件的磁盘对账：监听事件 / 聚焦 / 轮询兜底都走这里。
   * 本地没有未保存改动 → 直接采用磁盘（优先磁盘）；有未保存改动 → 同一个冲突框。
   */
  const externalCheckBody = async () => {
    if (!isTauriRuntime() || conflictPathRef.current) return
    const paths = openPathsRef.current.filter((path) => isExternalTextPath(path))
    for (const path of paths) {
      const change = await readExternalChange(path)
      if (!change.stamp.mtime) {
        // 被外部删除：不提示，内容保留；只有手动保存才重建，关标签就丢弃。
        externalMissingRef.current[path] = true
        continue
      }
      if (externalMissingRef.current[path]) delete externalMissingRef.current[path]
      if (!change.changed) continue
      const plain = isExternalPlainTextPath(path)
      const dirty =
        path === activeRef.current
          ? plain
            ? plainDirtyRef.current
            : dirtyRef.current
          : false
      if (dirty) {
        const localBody =
          path === activeRef.current
            ? isPlainEditorPath(path)
              ? plainTextRef.current
              : editorRef.current?.getMarkdown() ?? ''
            : notesRef.current[path] ?? ''
        openExternalConflict(path, localBody, change.raw ?? '')
        return
      }
      adoptExternalDisk(path, change.raw ?? '', change.stamp)
    }
  }
  externalCheckRef.current = externalCheckBody

  const switchTo = useCallback(
    (path: string) => {
      if (!editor || path === activeRef.current) return
      const switchStart = import.meta.env.DEV ? performance.now() : 0
      // 直接切换（关标签、打开外部文件等）也取消之前挂起的异步打开
      openRequestRef.current += 1
      // 预热过的笔记/刚打开的外部文件可能没有 mtime 基准，切进来时补一次（异步，失败忽略）
      if (fileHashRef.current[path] === undefined) {
        if (isExternalTextPath(path)) {
          void recordExternalStamp(path).catch(() => undefined)
        } else if (notebookRootRef.current) {
          void recordFileStamp(notebookRootRef.current, path).catch(() => undefined)
        }
      }
      const oldPath = activeRef.current
      const oldIsPlain = oldPath ? isPlainEditorPath(oldPath) : false
      if (oldPath) {
        if (oldIsPlain) {
          cursorByPathRef.current[oldPath] =
            plainTextareaRef.current?.selectionStart ?? cursorByPathRef.current[oldPath] ?? 0
          scrollByPathRef.current[oldPath] = plainTextareaRef.current?.scrollTop ?? 0
        } else {
          cursorByPathRef.current[oldPath] = editor.state.selection.from
          if (scrollRef.current) {
            scrollByPathRef.current[oldPath] = scrollRef.current.scrollTop
          }
        }
      }
      const oldBody = oldPath
        ? oldIsPlain
          ? plainTextRef.current
          : editor.getMarkdown()
        : ''
      const oldDirty = oldIsPlain ? plainDirtyRef.current : dirtyRef.current
      if (oldPath) {
        // 切走前把最新正文/文档记回内存：否则切回来会命中过期的 JSON 缓存，
        // 显示成编辑前的内容，再保存就把旧内容写回磁盘（丢编辑）。
        notesRef.current[oldPath] = oldBody
        if (!oldIsPlain) {
          docJsonRef.current[oldPath] = { body: oldBody, json: editor.getJSON() }
        }
        updateSearchText(oldPath, oldBody)
        // 没有改动过就不写盘：切走/后台的标签不制造无谓写入，避免覆盖 Syncthing 同步过来的内容
        if (oldDirty && !unchanged(oldIsPlain)) {
          if (isExternalTextPath(oldPath)) {
            void persistExternalOnSwitch(oldPath, oldBody).catch(() => undefined)
          } else if (notebookRootRef.current) {
            if (oldIsPlain) {
              void writeNote(notebookRootRef.current, oldPath, oldBody).catch(() => undefined)
            } else {
              const oldItem = itemsRef.current.find((item) => item.path === oldPath)
              const frontmatter = {
                ...(frontmatterRef.current[oldPath] ?? {}),
                title: oldItem?.title ?? '未命名',
                ...(oldItem?.modified ? { modified: oldItem.modified } : {}),
              }
              void writeNote(
                notebookRootRef.current,
                oldPath,
                joinFrontmatter(frontmatter, oldBody),
              ).catch(() => undefined)
            }
          }
        }
      }
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = null
      }
      dirtyRef.current = false
      plainDirtyRef.current = false
      activeRef.current = path
      setOutlineArmed(false)
      setActivePath(path)
      const targetIsPlain = isPlainEditorPath(path)
      const savedCursor = cursorByPathRef.current[path]
      if (targetIsPlain) {
        const body = notesRef.current[path] ?? ''
        savedText.current = plainTextRef.current = body
        setPlainText(body)
        setPlainSelection(savedCursor ?? 0)
        withSilentCursor(() => clearEditorContent(editor))
        const savedScroll = scrollByPathRef.current[path]
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (activeRef.current !== path) return
            const textarea = plainTextareaRef.current
            if (!textarea) return
            const position = Math.min(Math.max(0, savedCursor ?? 0), textarea.value.length)
            textarea.setSelectionRange(position, position)
            textarea.scrollTop = savedScroll ?? 0
          })
        })
      } else {
        plainTextRef.current = ''
        setPlainText('')
        setPlainSelection(0)
        const body = notesRef.current[path] ?? ''
        const cached = docJsonRef.current[path]
        if (cached && cached.body === body) {
          withSilentCursor(() => loadEditorJson(editor, cached.json))
        } else {
          withSilentCursor(() => loadMarkdownContent(editor, body))
          docJsonRef.current[path] = { body, json: editor.getJSON() }
        }
        // setContent 会把上一篇的选区映射进新文档（位置越界就落到末尾），
        // 所以这里必须显式给一个确定的位置：有记录用记录，没有就回到开头。
        editor.commands.setTextSelection(
          savedCursor
            ? Math.min(Math.max(1, savedCursor), editor.state.doc.content.size)
            : 1,
        )
        const savedScroll = scrollByPathRef.current[path]
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            // 两帧内可能又切走了，别把上一篇的光标/滚动套到当前笔记上
            if (activeRef.current !== path) return
            if (savedScroll !== undefined) {
              if (scrollRef.current) scrollRef.current.scrollTop = savedScroll
            } else if (scrollRef.current) {
              scrollRef.current.scrollTop = 0
            }
            if (savedScroll === undefined && savedCursor) {
              const position = Math.min(
                Math.max(1, savedCursor),
                editor.state.doc.content.size,
              )
              editor.chain().setTextSelection(position).scrollIntoView().run()
            }
          })
        })
      }
      setOpenPaths((previous) =>
        previous.includes(path) ? previous : [...previous, path],
      )
      if (import.meta.env.DEV) {
        const perfWindow = window as unknown as { __perfSamples?: Array<{ kind: string; ms: number }> }
        perfWindow.__perfSamples = perfWindow.__perfSamples ?? []
        perfWindow.__perfSamples.push({
          kind: 'switch-sync',
          ms: +(performance.now() - switchStart).toFixed(1),
        })
        window.requestAnimationFrame(() => {
          perfWindow.__perfSamples!.push({
            kind: 'switch-frame',
            ms: +(performance.now() - switchStart).toFixed(1),
          })
        })
      }
    },
    [editor],
  )

  const syncMetaFromItems = (nextItems: WorkspaceItem[], persist = true) => {
    if (!notebookRoot) return
    const previousByPath = new Map(
      [...metaRef.current.folders, ...metaRef.current.notes].map((entry) => [
        entry.path,
        entry,
      ]),
    )
    const previousById = new Map(
      [...metaRef.current.folders, ...metaRef.current.notes]
        .filter((entry) => entry.id)
        .map((entry) => [entry.id as string, entry]),
    )
    const folders = []
    const notes = []
    for (const item of nextItems) {
      const byPath = previousByPath.get(item.path)
      const old =
        (item.id ? previousById.get(item.id) : undefined) ??
        (byPath?.id ? undefined : byPath)
      const contentHash =
        item.kind === 'note' ? item.contentHash ?? old?.contentHash : undefined
      const entry = {
        ...(item.id ? { id: item.id } : {}),
        path: item.path,
        created: old?.created || item.created,
        modified: item.modified,
        ...(contentHash ? { contentHash } : {}),
        title: item.title,
      }
      if (item.kind === 'folder') folders.push(entry)
      else if (item.kind === 'note') notes.push(entry)
    }
    const meta = updateMetaIfChanged(metaRef.current, {
      version: 1,
      update: metaRef.current.update,
      folders,
      notes,
    })
    metaRef.current = meta
    // persist=false 时只更新内存 meta，等待兜底落盘；笔记内容保存走立即写盘。
    if (!persist) {
      metaDirtyRef.current = true
      return
    }
    metaDirtyRef.current = false
    void saveNotebookMeta(notebookRoot, meta).catch((error) => {
      message.error(`保存 meta.yaml 失败：${String(error)}`)
    })
  }

  const openNote = useCallback(
    async (path: string) => {
      const perfWindow = window as unknown as {
        __perfSamples?: Array<{ kind: string; ms: number }>
        __lastNavClick?: { t: number; path: string }
      }
      const perf = () => {
        if (!import.meta.env.DEV) return
        perfWindow.__perfSamples = perfWindow.__perfSamples ?? []
      }
      perf()
      const mark = (kind: string, ms: number) => {
        if (!import.meta.env.DEV) return
        perfWindow.__perfSamples!.push({ kind, ms: +ms.toFixed(1) })
      }
      const openStart = performance.now()
      // 点下去先记当前光标，后面的读文件/哈希是异步的，不能等它们回来才记
      recordCurrentCursor()
      const requestToken = ++openRequestRef.current
      if (notesRef.current[path] === undefined && notebookRootRef.current) {
        try {
          const readStart = performance.now()
          const raw = await readNote(notebookRootRef.current, path)
          mark('open-read', performance.now() - readStart)
          const stampStart = performance.now()
          await recordFileStamp(notebookRootRef.current, path)
          mark('open-stamp', performance.now() - stampStart)
          if (isPlainTextPath(path)) {
            notesRef.current[path] = raw
            frontmatterRef.current[path] = {}
          } else {
            const parsed = splitFrontmatter(raw)
            notesRef.current[path] = parsed.body
            frontmatterRef.current[path] = parsed.data
          }
        } catch {
          notesRef.current[path] = ''
          frontmatterRef.current[path] = {}
        }
      }
      if (notebookRootRef.current && fileHashRef.current[path] === undefined) {
        const stampStart = performance.now()
        await recordFileStamp(notebookRootRef.current, path)
        mark('open-stamp2', performance.now() - stampStart)
      }
      // 读文件期间用户可能又点了别的标签，这时不要再切过去
      if (requestToken !== openRequestRef.current) return
      mark('open-before-switch', performance.now() - openStart)
      switchTo(path)
      const nav = perfWindow.__lastNavClick
      if (nav && nav.path === path) mark('open-total-from-click', performance.now() - nav.t)
    },
    [recordFileStamp, switchTo],
  )

  const existingExternalTab = (path: string) => {
    const key = windowFileKey(path)
    return externalTabPathsRef.current.find(candidate =>
      windowFileKey(candidate) === key && notesRef.current[candidate] !== undefined,
    )
  }

  const openExternalContent = useCallback(
    (path: string, raw: string) => {
      const existing = existingExternalTab(path)
      if (existing) {
        switchTo(existing)
        return
      }
      // 多个请求可能在 React 提交状态之前连续到达。
      externalTabPathsRef.current = [...externalTabPathsRef.current, path]
      cacheExternalFile(path, raw)
      delete externalMissingRef.current[path]
      void recordExternalStamp(path).catch(() => undefined)
      setExternalTabPaths((previous) =>
        previous.includes(path) ? previous : [...previous, path],
      )
      switchTo(path)
    },
    [switchTo],
  )

  const openExternalPath = useCallback(
    async (path: string) => {
      if (!isTauriRuntime() || !isExternalTextPath(path)) return
      const existing = existingExternalTab(path)
      if (existing) {
        switchTo(existing)
        return
      }
      try {
        const raw = await readMarkdownFile(path)
        openExternalContent(path, raw)
      } catch (error) {
        message.error(`打开文件失败：${String(error)}`)
      }
    },
    [openExternalContent, switchTo],
  )

  // 恢复上次独立打开的 md；路径不存在时静默忽略。
  const restoreExternalTabs = useCallback(async () => {
    if (externalSessionReadyRef.current) return
    externalSessionReadyRef.current = true
    if (!isTauriRuntime()) return

    const stored = externalSessionAtStart
    if (stored.paths.length === 0) return
    const loaded = await Promise.all(
      stored.paths.map(async (path) => {
        try {
          return { path, raw: await readMarkdownFile(path) }
        } catch {
          return null
        }
      }),
    )
    const valid = loaded.filter(
      (entry): entry is { path: string; raw: string } => entry !== null,
    )
    const validPaths = valid.map((entry) => entry.path)
    setExternalTabPaths(validPaths)
    for (const entry of valid) {
      cacheExternalFile(entry.path, entry.raw)
      delete externalMissingRef.current[entry.path]
      void recordExternalStamp(entry.path).catch(() => undefined)
    }
    if (validPaths.length === 0) return

    setOpenPaths((previous) => {
      const next = [...previous]
      for (const path of validPaths) {
        if (!next.includes(path)) next.push(path)
      }
      return next
    })
    if (stored.active && validPaths.includes(stored.active)) {
      switchTo(stored.active)
    } else if (FILES_ONLY) {
      switchTo(validPaths[0])
    }
  }, [switchTo])

  // 从资源管理器拖入 .md/.markdown：作为独立标签页打开，不进入文件树。
  useEffect(() => {
    if (!isTauriRuntime()) return
    let disposed = false
    let unlisten: (() => void) | undefined
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== 'drop') return
        for (const path of event.payload.paths) {
          if (isExternalTextPath(path)) {
            void openExternalPath(path)
          } else {
            message.warning(
              `不支持此格式：${fileNameOf(path)}（只支持 Markdown 与纯文本文件）`,
            )
          }
        }
      })
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [openExternalPath])

  // Windows 文件关联/命令行打开：单实例插件会把第二个实例的参数转成事件，
  // 首次启动的参数由后端先排队，前端就绪后再取。两者都只取一次队列，避免重复打开。
  useEffect(() => {
    if (NOTEBOOK_ONLY || !editor || booting || !isTauriRuntime()) return
    let disposed = false
    let unlisten: UnlistenFn | undefined
    let pending = Promise.resolve()
    const drain = () => {
      pending = pending.then(async () => {
        if (disposed) return
        for (const path of await takePendingOpenFiles()) {
          if (disposed) return
          await openExternalPath(path)
        }
      }).catch(error => { message.error(`读取待打开文件失败：${String(error)}`) })
      return pending
    }
    void (async () => {
      try {
        const stop = await listen('open-file-request', () => {
          void drain()
        })
        if (disposed) {
          stop()
          return
        }
        unlisten = stop
        await drain()
      } catch (error) {
        console.warn('监听打开文件请求失败：', error)
      }
    })()
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [booting, editor, openExternalPath])

  const openSearchResult = async (
    path: string,
    query: string,
    match: 'title' | 'content',
  ) => {
    await openNote(path)
    if (isPlainTextPath(path)) {
      window.setTimeout(() => {
        const textarea = plainTextareaRef.current
        if (!textarea) return
        const text = textarea.value
        const index =
          match === 'content' && query
            ? text.toLowerCase().indexOf(query.toLowerCase())
            : 0
        const start = index >= 0 ? index : 0
        textarea.focus()
        textarea.setSelectionRange(
          start,
          match === 'content' ? start + query.length : start,
        )
      }, 0)
      return
    }
    if (!editor) return
    window.setTimeout(() => {
      const hits = findInDocument(editor, query)
      if (hits.length > 0) {
        editor.commands.focus()
        selectFindMatch(editor, hits[0])
      } else if (match === 'title') {
        editor.commands.focus()
        editor.commands.setTextSelection(1)
      }
    }, 0)
  }

  const migrateStableIds = async (
    root: string,
    snapshot: WorkspaceItem[],
    token: number,
    includeFolders = true,
  ) => {
    const timeOf = (value: string | undefined) => {
      const parsed = Date.parse(normalizeInstant(value))
      return Number.isFinite(parsed) ? parsed : NaN
    }
    const targets = snapshot.filter((item) => {
      if (item.kind === 'folder') return includeFolders && !item.id
      if (item.kind !== 'note' || !/\.(md|markdown)$/i.test(item.path)) return false
      if (!item.id) return true
      const header = timeOf(item.headerModified)
      const modified = timeOf(item.modified)
      return !item.headerModified || !Number.isFinite(header) ||
        (Number.isFinite(modified) && header < modified)
    })
    if (targets.length === 0) return
    type Update = {
      path: string
      kind: WorkspaceItem['kind']
      id?: string
      headerModified?: string
    }
    const updates: Update[] = []

    for (let index = 0; index < targets.length; index += 8) {
      const chunk = targets.slice(index, index + 8)
      await Promise.all(
        chunk.map(async (item) => {
          const assignedId = item.id ? undefined : newStableId()
          const targetModified = normalizeInstant(item.modified)
          const targetTime = Date.parse(targetModified)
          const headerTime = timeOf(item.headerModified)
          const needsModified = Number.isFinite(targetTime) && (
            !item.headerModified || !Number.isFinite(headerTime) || headerTime < targetTime
          )
          try {
            if (item.kind === 'folder') {
              if (!assignedId) return
              await writeWorkspaceFile(root, `${item.path}/${FOLDER_ID_FILE}`, assignedId)
              updates.push({ path: item.path, kind: item.kind, id: assignedId })
              return
            }
            // 用户正在编辑时不要用磁盘旧内容覆盖正文；ID 先放进 frontmatter 缓存，
            // modified 由下一次正常保存一起写回。
            if (item.path === activeRef.current && dirtyRef.current) {
              if (assignedId) updates.push({ path: item.path, kind: item.kind, id: assignedId })
              return
            }
            const raw = await readNote(root, item.path)
            let next = raw
            if (assignedId) next = withFrontmatterId(next, assignedId, true)
            if (needsModified) next = withFrontmatterModified(next, targetModified)
            if (next === raw) {
              if (assignedId) {
                try {
                  const existing = splitFrontmatter(raw).data.id
                  if (typeof existing === 'string' && existing) {
                    updates.push({ path: item.path, kind: item.kind, id: existing })
                  }
                } catch {
                  // 无法解析时留给下次扫描。
                }
              }
              return
            }
            await writeNote(root, item.path, next)
            updates.push({
              path: item.path,
              kind: item.kind,
              ...(assignedId ? { id: assignedId } : {}),
              ...(needsModified ? { headerModified: targetModified } : {}),
            })
          } catch (error) {
            console.warn('迁移笔记头失败：', item.path, error)
          }
        }),
      )
      if (token !== notebookLoadTokenRef.current) return
    }

    if (updates.length === 0 || token !== notebookLoadTokenRef.current) return
    const idByPath = new Map(
      updates.flatMap((update) => (update.id ? [[update.path, update.id] as const] : [])),
    )
    const modifiedByPath = new Map(
      updates.flatMap((update) =>
        update.headerModified ? [[update.path, update.headerModified] as const] : [],
      ),
    )
    setItems((previous) =>
      previous.map((item) => {
        const id = idByPath.get(item.path) ?? item.id
        const headerModified = modifiedByPath.get(item.path) ?? item.headerModified
        if (id === item.id && headerModified === item.headerModified) return item
        return {
          ...item,
          ...(id ? { id } : {}),
          ...(headerModified ? { headerModified } : {}),
        }
      }),
    )
    for (const update of updates) {
      if (update.kind !== 'note') continue
      frontmatterRef.current[update.path] = {
        ...(frontmatterRef.current[update.path] ?? {}),
        ...(update.id ? { id: update.id } : {}),
        ...(update.headerModified ? { modified: update.headerModified } : {}),
      }
    }
    if (idByPath.size > 0) {
      const applyIds = (entries: typeof metaRef.current.notes) =>
        entries.map((entry) =>
          idByPath.has(entry.path)
            ? { ...entry, id: idByPath.get(entry.path) }
            : entry,
        )
      metaRef.current = touchMetaUpdate({
        ...metaRef.current,
        folders: applyIds(metaRef.current.folders),
        notes: applyIds(metaRef.current.notes),
      })
      void saveNotebookMeta(root, metaRef.current).catch((error) => {
        console.warn('保存稳定 ID 到 meta.yaml 失败：', error)
      })
    }
  }

  const ensureFolderIdFiles = async (
    root: string,
    snapshot: WorkspaceItem[],
    token: number,
    existingMarkers: Set<string> = new Set(),
  ) => {
    const folders = snapshot.filter((item) => item.kind === 'folder')
    if (folders.length === 0) return
    const updates: Array<{ path: string; id: string }> = []
    for (let index = 0; index < folders.length; index += 8) {
      const chunk = folders.slice(index, index + 8)
      await Promise.all(
        chunk.map(async (item) => {
          if (existingMarkers.has(item.path) && item.id) return
          const id = item.id ?? newStableId()
          try {
            await writeWorkspaceFile(root, `${item.path}/${FOLDER_ID_FILE}`, id)
            if (!item.id) updates.push({ path: item.path, id })
          } catch (error) {
            console.warn('写入文件夹 ID 失败：', item.path, error)
          }
        }),
      )
      if (token !== notebookLoadTokenRef.current) return
    }
    if (updates.length === 0 || token !== notebookLoadTokenRef.current) return
    const idByPath = new Map(updates.map((update) => [update.path, update.id]))
    setItems((previous) =>
      previous.map((item) =>
        idByPath.has(item.path)
          ? { ...item, id: idByPath.get(item.path) }
          : item,
      ),
    )
    metaRef.current = touchMetaUpdate({
      ...metaRef.current,
      folders: metaRef.current.folders.map((entry) =>
        idByPath.has(entry.path)
          ? { ...entry, id: idByPath.get(entry.path) }
          : entry,
      ),
    })
    void saveNotebookMeta(root, metaRef.current).catch((error) => {
      console.warn('保存文件夹 ID 到 meta.yaml 失败：', error)
    })
  }

  const applyNotebook = async (
    data: NotebookData,
    options: { silent?: boolean } = {},
  ) => {
    // 切换笔记区前，把上一份 meta 的待写改动落盘（低频自动保存兜底）
    if (
      notebookRootRef.current &&
      notebookRootRef.current !== data.root &&
      metaDirtyRef.current
    ) {
      void saveNotebookMeta(notebookRootRef.current, metaRef.current).catch(() => undefined)
      metaDirtyRef.current = false
    }
    if (syncCopies.running.current) return
    const token = ++notebookLoadTokenRef.current
    const reconciliation = await syncCopies.reconcile(data, () => token === notebookLoadTokenRef.current, options.silent)
    if (!reconciliation || token !== notebookLoadTokenRef.current) return
    if (options.silent && editing()) {
      fsSyncPendingRef.current = true
      setFsSyncWaiting(true)
      return
    }
    data = reconciliation.data
    for (const path of reconciliation.changed) {
      delete fileHashRef.current[path]
      delete fileMtimeRef.current[path]
      delete imageRefsSignatureRef.current[`${data.root}::${path}`]
    }
    uiStateReadyRef.current = false
    // 三个文件互不依赖，并行读，少等两轮磁盘/IPC。
    const [loadedMeta, loadedUiState, loadedSettings] = await Promise.all([
      loadNotebookMeta(data.root),
      loadNotebookUiState(data.root),
      loadNotebookSettings(data.root),
    ])
    let loadedUi = loadedUiState
    const nextSettings = loadedSettings ?? settingsRef.current
    setSettings(nextSettings)
    settingsRef.current = nextSettings
    if (loadedUi?.sidebarWidth !== undefined) {
      sidebarResize.setWidth(loadedUi.sidebarWidth)
    }
    if (loadedUi?.outlineWidth !== undefined) {
      outlineResize.setWidth(loadedUi.outlineWidth)
    }
    setSortKey(loadedUi?.sortKey ?? 'created')
    setSortOrder(loadedUi?.sortOrder ?? 'desc')
    const merged = notebookItemsWithMeta(data, loadedMeta)
    const mapped = merged.items
    // 外部移动/改名后，用笔记稳定 ID 找到旧路径→新路径，先修图片链接和索引，
    // 再把标签/光标/展开状态一起搬到新路径。
    // 安卓 SAF 根是 URI JSON；文件监听与外部路径同步只用于 Windows 桌面端。
    const isSafRoot = data.root.trimStart().startsWith('{')
    const pathMoves = isSafRoot
      ? { note: new Map<string, string>(), folder: new Map<string, string>() }
      : computeStablePathMoves(loadedMeta, data)
    if (pathMoves.note.size > 0 && isTauriRuntime()) {
      try {
        await applyNotePathMoves(data.root, noteMovePairs(pathMoves))
      } catch (error) {
        message.warning(`同步图片链接失败：${String(error)}`)
      }
    }
    if (loadedUi) loadedUi = remapUiStatePaths(loadedUi, pathMoves)
    metaRef.current = merged.meta
    if (!reconciliation.compared.has(META_PATH) && needsMetaWrite(loadedMeta, merged.meta)) {
      void saveNotebookMeta(data.root, merged.meta).catch((error) => {
        message.error(`保存 meta.yaml 失败：${String(error)}`)
      })
    }
    if (nextSettings.folderIdsEnabled) {
      const markerPaths = new Set(
        data.entries
          .filter((entry) => entry.kind === 'folder' && entry.id)
          .map((entry) => entry.path),
      )
      void ensureFolderIdFiles(data.root, mapped, token, markerPaths)
    } else {
      // 关闭时保留 meta 里的文件夹 id，重新开启可以复用同一个 id。
      void removeFolderIds(data.root).catch((error) => {
        console.warn('移除 .mdynote-id 失败：', error)
      })
    }
    const allFolderKeys = mapped
      .filter((item) => item.kind === 'folder')
      .map((item) => item.path)
    const collapseLegacyTree =
      loadedUi?.legacyVersion === true && nextSettings.defaultTreeCollapsed
    const collapseLegacyOutline =
      loadedUi?.legacyVersion === true && nextSettings.defaultOutlineCollapsed
    const folderPathSet = new Set(allFolderKeys)
    setTreeExpandedKeys(
      collapseLegacyTree
        ? []
        : (loadedUi?.treeExpanded ??
            (nextSettings.defaultTreeCollapsed ? [] : allFolderKeys)
          ).filter((path) => folderPathSet.has(path)),
    )
    const keptExternalOutline = Object.fromEntries(
      Object.entries(outlineCollapsed).filter(([path]) =>
        isExternalTextPath(path),
      ),
    )
    setOutlineCollapsed(
      collapseLegacyOutline
        ? keptExternalOutline
        : {
            ...keptExternalOutline,
            ...Object.fromEntries(
              Object.entries(loadedUi?.outlineCollapsed ?? {}).filter(
                ([path]) => !isExternalTextPath(path),
              ),
            ),
          },
    )
    const noteEntries = data.entries.filter((entry) => entry.kind === 'note')
    const notePaths = new Set(
      mapped.filter((item) => item.kind === 'note').map((item) => item.path),
    )
    const savedOpenPaths = (loadedUi?.openPaths ?? []).filter((path) =>
      notePaths.has(path),
    )
    const first = mapped.find((item) => item.kind === 'note')
    const hasSavedUi = loadedUi !== null
    const savedActive = notePaths.has(loadedUi?.activePath ?? '')
      ? loadedUi!.activePath
      : ''
    // 有 ui-state 时尊重“关掉了所有标签”的空状态；只有首次打开笔记区才自动开第一篇。
    const restoredActive =
      savedActive || savedOpenPaths[0] || (hasSavedUi ? '' : (first?.path ?? ''))
    const restoredOpenPaths = hasSavedUi
      ? [...savedOpenPaths]
      : restoredActive
        ? [restoredActive]
        : []
    if (restoredActive && !restoredOpenPaths.includes(restoredActive)) {
      restoredOpenPaths.push(restoredActive)
    }
    // 已加载的独立文件标签跨笔记区保留；首次启动时等 restoreExternalTabs 再追加。
    const externalOpen = externalSessionReadyRef.current
      ? externalTabPathsRef.current
      : []
    const restoredTabs = [
      ...restoredOpenPaths,
      ...externalOpen.filter((path) => !restoredOpenPaths.includes(path)),
    ]
    const withoutExternal = <Value,>(record: Record<string, Value>) =>
      Object.fromEntries(
        Object.entries(record).filter(([path]) => !isExternalTextPath(path)),
      ) as Record<string, Value>
    const onlyExternal = <Value,>(record: Record<string, Value>) =>
      Object.fromEntries(
        Object.entries(record).filter(([path]) => isExternalTextPath(path)),
      ) as Record<string, Value>
    docJsonRef.current = {}
    cursorByPathRef.current = {
      ...onlyExternal(cursorByPathRef.current),
      ...withoutExternal(loadedUi?.cursor ?? {}),
    }
    scrollByPathRef.current = {
      ...onlyExternal(scrollByPathRef.current),
      ...withoutExternal(loadedUi?.scroll ?? {}),
    }

    setNotebookRoot(data.root)
    setNotebookName(data.name)
    moveHistoryRef.current = []
    setMoveHistory([])
    setOutlineArmed(false)
    try {
      localStorage.setItem(NOTEBOOK_ROOT_KEY, data.root)
      localStorage.removeItem(LEGACY_NOTEBOOK_ROOT_KEY)
    } catch {
      // localStorage 不可用时只影响下次自动打开
    }
    setItems(mapped)
    notesRef.current = onlyExternal(notesRef.current)
    frontmatterRef.current = onlyExternal(frontmatterRef.current)
    searchTextRef.current = onlyExternal(searchTextRef.current)
    // 在读到目标笔记前先清空 active，避免旧笔记路径被自动保存到新笔记区。
    activeRef.current = ''
    setActivePath('')
    setOpenPaths([])
    setFindOpen(false)

    // 只同步读当前打开的笔记，先把界面立起来；其余文件后台分批读取。
    if (restoredActive) {
      const restoredIsPlain = isPlainTextPath(restoredActive)
      try {
        const raw = await readNote(data.root, restoredActive)
        await recordFileStamp(data.root, restoredActive)
        if (token !== notebookLoadTokenRef.current) return
        if (restoredIsPlain) {
          notesRef.current[restoredActive] = raw
          frontmatterRef.current[restoredActive] = {}
          searchTextRef.current[restoredActive] = searchTextFor(restoredActive, raw)
        } else {
          const parsed = splitFrontmatter(raw)
          notesRef.current[restoredActive] = parsed.body
          frontmatterRef.current[restoredActive] = parsed.data
          searchTextRef.current[restoredActive] = searchTextFor(restoredActive, parsed.body)
        }
      } catch {
        if (token !== notebookLoadTokenRef.current) return
        notesRef.current[restoredActive] = ''
        frontmatterRef.current[restoredActive] = {}
      }
      activeRef.current = restoredActive
      setActivePath(restoredActive)
      setOpenPaths(restoredTabs)
      const savedCursor = cursorByPathRef.current[restoredActive]
      const savedScroll = scrollByPathRef.current[restoredActive]
      if (restoredIsPlain) {
        const body = notesRef.current[restoredActive] ?? ''
        savedText.current = plainTextRef.current = body
        setPlainText(body)
        setPlainSelection(savedCursor ?? 0)
        if (editor) withSilentCursor(() => clearEditorContent(editor!))
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            // 恢复期间用户可能已经切走了，别把恢复的位置套到别的笔记上
            if (activeRef.current !== restoredActive) return
            const textarea = plainTextareaRef.current
            if (!textarea) return
            const position = Math.min(Math.max(0, savedCursor ?? 0), textarea.value.length)
            textarea.setSelectionRange(position, position)
            textarea.scrollTop = savedScroll ?? 0
          })
        })
      } else {
        plainTextRef.current = ''
        setPlainText('')
        setPlainSelection(0)
        if (editor) withSilentCursor(() => loadMarkdownContent(editor!, notesRef.current[restoredActive] ?? ''))
        if (editor) {
          const position = savedCursor
            ? Math.min(Math.max(1, savedCursor), editor.state.doc.content.size)
            : 1
          editor.commands.setTextSelection(position)
        }
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (activeRef.current !== restoredActive) return
            if (savedScroll !== undefined) {
              if (scrollRef.current) scrollRef.current.scrollTop = savedScroll
            } else if (savedCursor && editor) {
              const position = Math.min(
                Math.max(1, savedCursor),
                editor.state.doc.content.size,
              )
              editor.chain().setTextSelection(position).scrollIntoView().run()
            }
          })
        })
      }
    } else {
      activeRef.current = ''
      setActivePath('')
      setOpenPaths(externalOpen)
      plainTextRef.current = ''
      setPlainText('')
      setPlainSelection(0)
      if (editor) withSilentCursor(() => clearEditorContent(editor!))
    }
    setPreview(isPlainEditorPath(activeRef.current) ? '' : editor?.getMarkdown() ?? '')
    uiStateReadyRef.current = true
    if (!options.silent) message.success(`已打开笔记区「${data.name}」`)
    // 后台给旧笔记/文件夹补稳定 ID；不阻塞首屏。
    if (!reconciliation.blocked.has(META_PATH)) {
      void migrateStableIds(data.root, mapped.filter(item => !reconciliation.blocked.has(item.path)), token, false)
    }

    // 后台预热搜索/切换所需正文，避免几百篇笔记时阻塞首屏。
    void (async () => {
      const chunkSize = 8
      for (let index = 0; index < noteEntries.length; index += chunkSize) {
        if (token !== notebookLoadTokenRef.current) return
        await Promise.all(
          noteEntries.slice(index, index + chunkSize).map(async (entry) => {
            if (notesRef.current[entry.path] !== undefined) return
            try {
              const raw = await readNote(data.root, entry.path)
              if (isPlainTextPath(entry.path)) {
                notesRef.current[entry.path] = raw
                frontmatterRef.current[entry.path] = {}
              } else {
                const parsed = splitFrontmatter(raw)
                notesRef.current[entry.path] = parsed.body
                frontmatterRef.current[entry.path] = parsed.data
              }
              // 搜索文本按需生成（getSearchText），启动/切标签时不做大笔记的 Markdown 解析
            } catch {
              notesRef.current[entry.path] = ''
              frontmatterRef.current[entry.path] = {}
            }
          }),
        )
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }
    })()
  }

  const syncExternalNotebook = async () => {
    const root = notebookRootRef.current
    if (!root) return
    if (fsSyncInFlightRef.current) {
      fsSyncPendingRef.current = true
      return
    }
    if (editing() || syncCopies.running.current) {
      fsSyncPendingRef.current = true
      setFsSyncWaiting(true)
      if (!fsSyncWarnedRef.current) {
        fsSyncWarnedRef.current = true
        message.info('检测到外部文件变化；先保存当前笔记，之后会自动刷新')
      }
      return
    }
    fsSyncInFlightRef.current = true
    fsSyncPendingRef.current = false
    setFsSyncWaiting(false)
    try {
      const data = await scanNotebook(root)
      if (root !== notebookRootRef.current) return
      await applyNotebookRef.current(data, { silent: true })
    } catch (error) {
      console.warn('同步外部文件变化失败：', error)
    } finally {
      fsSyncInFlightRef.current = false
      if (fsSyncPendingRef.current) {
        fsSyncPendingRef.current = false
        if (editing() || syncCopies.running.current) {
          setFsSyncWaiting(true)
        } else {
          void fsSyncRef.current()
        }
      }
    }
  }
  applyNotebookRef.current = applyNotebook
  fsSyncRef.current = syncExternalNotebook

  useEffect(() => {
    if (fsSyncWaiting) {
      const timer = window.setInterval(() => {
        if (editing() || syncCopies.running.current) return
        setFsSyncWaiting(false)
        fsSyncWarnedRef.current = false
        void fsSyncRef.current()
      }, 700)
      return () => window.clearInterval(timer)
    }
  }, [fsSyncWaiting])

  useEffect(() => {
    if (!isTauriRuntime()) return
    if (notebookRoot && notebookRoot.trimStart().startsWith('{')) return
    if (!notebookRoot && !hasExternalTabs) return
    let disposed = false
    let unlistenNotebook: UnlistenFn | undefined
    let unlistenExternal: UnlistenFn | undefined
    void (async () => {
      try {
        if (FILES_ONLY) {
          const stop = await listen('external-fs-changed', () => {
            if (!disposed) void externalCheckRef.current()
          })
          if (disposed) stop()
          else unlistenExternal = stop
          return
        }
        const stopNotebook = await listen<{ root?: string }>('notebook-fs-changed', (event) => {
          if (disposed) return
          const root = notebookRootRef.current
          if (!root) return
          if (event.payload?.root && !sameWatchRoot(event.payload.root, root)) return
          void fsSyncRef.current()
        })
        if (disposed) {
          stopNotebook()
          return
        }
        unlistenNotebook = stopNotebook
        const stopExternal = await listen<{ paths?: string[] }>('external-fs-changed', () => {
          if (disposed) return
          void externalCheckRef.current()
        })
        if (disposed) {
          stopExternal()
          return
        }
        unlistenExternal = stopExternal
        // 没有笔记区时也启动监听（只订阅外部文件目录）；传空字符串表示不监听根目录
        await startNotebookWatch(notebookRoot)
      } catch (error) {
        console.warn('启动文件监听失败：', error)
        if (!disposed) {
          message.warning(`文件路径监听启动失败：${String(error)}`)
        }
      }
    })()
    return () => {
      disposed = true
      unlistenNotebook?.()
      unlistenExternal?.()
      if (!FILES_ONLY) void stopNotebookWatch().catch(() => undefined)
    }
  }, [notebookRoot, hasExternalTabs])

  // 独立文件标签变化时更新要监听的外部文件目录（内容变化也能触发）。
  useEffect(() => {
    if (!isTauriRuntime()) return
    if (notebookRoot && notebookRoot.trimStart().startsWith('{')) return
    void setExternalWatchFiles(externalTabPaths).catch((error) => {
      console.warn('登记外部文件监听失败：', error)
    })
  }, [notebookRoot, externalTabPaths])

  useEffect(() => {
    setFsSyncWaiting(false)
    fsSyncPendingRef.current = false
    fsSyncWarnedRef.current = false
  }, [notebookRoot])

  useEffect(() => {
    if (!editor || !isTauriRuntime()) return
    if (FILES_ONLY) {
      // 独立窗口只恢复本窗口标签；队列在恢复完成后消费，确保双击目标最终激活。
      void restoreExternalTabs().finally(() => setBooting(false))
      return
    }
    if (FORCE_WELCOME) {
      setBooting(false)
      void restoreExternalTabs()
      return
    }
    const root = readSavedNotebookRoot()
    if (!root) {
      setBooting(false)
      void restoreExternalTabs()
      return
    }
    void scanNotebook(root)
      .then(async (data) => {
        await applyNotebook(data)
        // 笔记区铺好后再撤启动页，用户不会先看到欢迎页。
        setBooting(false)
        void restoreExternalTabs().catch(() => undefined)
      })
      .catch(() => {
        try {
          localStorage.removeItem(NOTEBOOK_ROOT_KEY)
          localStorage.removeItem(LEGACY_NOTEBOOK_ROOT_KEY)
        } catch {
          // ignore
        }
        setBooting(false)
        void restoreExternalTabs()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  // 独立文件标签只在客户端本地记录，不写进笔记区的 ui-state.json。
  useEffect(() => {
    if (booting || !externalSessionReadyRef.current) return
    saveExternalTabsSession({
      paths: externalTabPaths,
      active: isExternalTextPath(activePath) ? activePath : '',
    }, FILES_ONLY)
  }, [externalTabPaths, activePath, booting])

  // 标签拖拽排序后同步独立文件的顺序，下次启动按同样顺序恢复。
  useEffect(() => {
    const ordered = openPaths.filter((path) => isExternalTextPath(path))
    if (ordered.length !== externalTabPaths.length) return
    if (ordered.every((path) => externalTabPaths.includes(path))) {
      if (ordered.some((path, index) => path !== externalTabPaths[index])) {
        setExternalTabPaths(ordered)
      }
    }
  }, [openPaths, externalTabPaths])

  const buildNotebookUiSnapshot = () => {
    const isNotebookPath = (path: string) => !isExternalTextPath(path)
    return {
      version: 2 as const,
      openPaths: openPaths.filter(isNotebookPath),
      activePath: isExternalTextPath(activePath) ? '' : activePath,
      cursor: Object.fromEntries(
        Object.entries(cursorByPathRef.current).filter(([path]) =>
          isNotebookPath(path),
        ),
      ),
      scroll: Object.fromEntries(
        Object.entries(scrollByPathRef.current).filter(([path]) =>
          isNotebookPath(path),
        ),
      ),
      treeExpanded: treeExpandedKeys,
      sortKey,
      sortOrder,
      outlineCollapsed: Object.fromEntries(
        Object.entries(outlineCollapsedRef.current).filter(([path]) =>
          isNotebookPath(path),
        ),
      ),
      sidebarWidth: sidebarResize.width,
      outlineWidth: outlineResize.width,
    }
  }
  uiSnapshotRef.current = buildNotebookUiSnapshot

  // 树展开/排序这种操作一发生就补一次写盘，避免用户点完马上关窗口时只靠 300ms 防抖。
  const persistUiState = (overrides: Partial<NotebookUiState> = {}) => {
    const root = notebookRootRef.current
    if (!root || !uiStateReadyRef.current) return
    void saveNotebookUiState(root, {
      ...uiSnapshotRef.current(),
      ...overrides,
    }).catch(() => undefined)
  }

  useEffect(() => {
    if (!notebookRoot || !uiStateReadyRef.current) return
    const snapshot = buildNotebookUiSnapshot
    // 光标/滚动位置只在内存里更新；这里 1 秒防抖统一写一次 ui-state，
    // 另外在窗口失焦、页面隐藏、关闭前各补一次，避免频繁写盘。
    const timer = window.setTimeout(() => {
      void saveNotebookUiState(notebookRoot, snapshot()).catch(() => undefined)
    }, 1000)
    const preserve = () => {
      void saveNotebookUiState(notebookRoot, snapshot()).catch(() => undefined)
    }
    const preserveWhenHidden = () => {
      if (document.visibilityState === 'hidden') preserve()
    }
    window.addEventListener('blur', preserve)
    document.addEventListener('visibilitychange', preserveWhenHidden)
    window.addEventListener('beforeunload', preserve)
    window.addEventListener('pagehide', preserve)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', preserve)
      document.removeEventListener('visibilitychange', preserveWhenHidden)
      window.removeEventListener('beforeunload', preserve)
      window.removeEventListener('pagehide', preserve)
    }
  }, [
    notebookRoot,
    openPaths,
    activePath,
    treeExpandedKeys,
    sortKey,
    sortOrder,
    sidebarResize.width,
    outlineResize.width,
    scrollTick,
  ])

  // 两个窗口独立关闭。不能让关闭动作抢在最后一次文件写入前面。
  useEffect(() => {
    if (!isTauriRuntime()) return
    let disposed = false
    let unlisten: (() => void) | undefined
    let closing = false

    const saveAndExit = async (event: { preventDefault: () => void }) => {
      event.preventDefault()
      if (closing || conflictPathRef.current) return
      closing = true
      if (isExternalTextPath(activeRef.current) && (dirtyRef.current || plainDirtyRef.current)) {
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
        try {
          await saveCurrentRef.current(true)
        } catch (error) {
          message.error(`保存失败：${String(error)}`)
        }
        if (editing()) {
          closing = false
          if (!conflictPathRef.current) message.warning('文件尚未保存，请确认后再关闭窗口')
          return
        }
      }
      const exit = () => {
        void exitApp().catch(error => {
          closing = false
          message.error(`关闭窗口失败：${String(error)}`)
        })
      }
      const root = notebookRootRef.current
      const timeout = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 800)
      })
      const sizePromise = captureWindowSize()
      if (!root || !uiStateReadyRef.current) {
        void Promise.race([sizePromise, timeout]).finally(exit)
        return
      }
      void Promise.race([
        Promise.all([
          saveNotebookUiState(root, uiSnapshotRef.current()).catch(() => undefined),
          sizePromise,
        ]),
        timeout,
      ]).finally(exit)
    }

    try {
      void getCurrentWindow()
        .onCloseRequested(saveAndExit)
        .then((stop) => {
          if (disposed) stop()
          else unlisten = stop
        })
        .catch(() => undefined)
    } catch {
      // 测试或非 Tauri 环境没有 window API 时忽略。
    }

    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    if (!editor) return
    const update = () => {
      // 加载/切换内容时产生的选区变化不算用户光标；目标是 TXT 时由 textarea 自己记录
      if (silentCursorRef.current) return
      const path = activeRef.current
      if (!path || isPlainTextPath(path)) return
      cursorByPathRef.current[path] = editor.state.selection.from
    }
    editor.on('selectionUpdate', update)
    return () => {
      editor.off('selectionUpdate', update)
    }
  }, [editor])

  useEffect(() => {
    if (!activePath) return
    const element = isPlainEditorPath(activePath)
      ? plainTextareaRef.current
      : scrollRef.current
    if (!element) return
    let timer = 0
    const update = () => {
      // 用实时路径：切换时共享的滚动容器会触发 scroll，闭包里的旧 activePath 会写错笔记
      const path = activeRef.current
      if (!path) return
      scrollByPathRef.current[path] = element.scrollTop
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setScrollTick((value) => value + 1), 250)
    }
    element.addEventListener('scroll', update, { passive: true })
    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('scroll', update)
    }
  }, [activePath, editor])

  const handleOpenNotebook = async () => {
    if (!isTauriRuntime()) {
      message.info('打开笔记区需要在 Tauri 客户端中使用')
      return
    }
    setNotebookBusy(true)
    try {
      const data = await openNotebookFolder()
      if (data) await applyNotebook(data)
    } catch (error) {
      message.error(`打开笔记区失败：${String(error)}`)
    } finally {
      setNotebookBusy(false)
    }
  }

  const handleOpenExternalFile = async () => {
    if (!isTauriRuntime()) {
      message.info('打开文件需要在 Tauri 客户端中使用')
      return
    }
    try {
      const file = await openTextFile()
      if (!file) return
      if (!isSupportedTextFile(file.path)) {
        message.warning(`不支持此格式：${fileNameOf(file.path)}（只支持 Markdown 与纯文本文件）`)
        return
      }
      openExternalContent(file.path, file.content)
    } catch (error) {
      message.error(`打开文件失败：${String(error)}`)
    }
  }

  const handleCreateNotebook = async () => {
    const name = newNotebookName.trim()
    if (!name) {
      message.warning('请填写笔记区名称')
      return
    }
    if (!isTauriRuntime()) {
      message.info('新建笔记区需要在 Tauri 客户端中使用')
      return
    }

    setNotebookBusy(true)
    try {
      const parent = await pickFolder()
      if (!parent) return
      const data = await createNotebook(parent, name)
      setNewNotebookOpen(false)
      setNewNotebookName('')
      await applyNotebook(data)
    } catch (error) {
      message.error(`新建笔记区失败：${String(error)}`)
    } finally {
      setNotebookBusy(false)
    }
  }

  const closeClient = () => {
    if (activeRef.current) {
      if (isPlainEditorPath(activeRef.current)) {
        cursorByPathRef.current[activeRef.current] =
          plainTextareaRef.current?.selectionStart ?? 0
        scrollByPathRef.current[activeRef.current] =
          plainTextareaRef.current?.scrollTop ?? 0
      } else if (editor) {
        cursorByPathRef.current[activeRef.current] = editor.state.selection.from
        if (scrollRef.current) {
          scrollByPathRef.current[activeRef.current] = scrollRef.current.scrollTop
        }
      }
    }
    if (notebookRoot && uiStateReadyRef.current) {
      void saveNotebookUiState(
        notebookRoot,
        buildNotebookUiSnapshot(),
      ).catch(() => undefined)
    }
    if (isTauriRuntime()) {
      void getCurrentWindow().close()
    } else {
      window.close()
    }
  }

  const reorderTab = (
    from: string,
    to: string,
    side: 'before' | 'after' = 'before',
  ) => {
    setOpenPaths((previous) => {
      if (from === to) return previous
      const fromIndex = previous.indexOf(from)
      if (fromIndex < 0) return previous
      const next = [...previous]
      next.splice(fromIndex, 1)
      const toIndex = next.indexOf(to)
      if (toIndex < 0) return previous
      next.splice(side === 'after' ? toIndex + 1 : toIndex, 0, from)
      return next
    })
  }

  useEffect(() => {
    const resolveDropTarget = (
      clientX: number,
      clientY: number,
      fromPath: string,
    ): { path: string; side: 'before' | 'after' } | null => {
      const element = document.elementFromPoint(clientX, clientY)
      const target = element?.closest<HTMLElement>('[data-tab-path]')
      const targetPath = target?.dataset.tabPath
      if (!targetPath || targetPath === fromPath) return null
      const rect = target.getBoundingClientRect()
      return {
        path: targetPath,
        side: clientX < rect.left + rect.width / 2 ? 'before' : 'after',
      }
    }

    const move = (event: PointerEvent) => {
      const drag = pointerDragRef.current
      if (!drag) return
      if (!drag.active) {
        // 双重判定：既要移动够远，也要按住够久。只满足一个就还是单击。
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
        if (distance < TAB_DRAG_DISTANCE) return
        if (performance.now() - drag.startedAt < TAB_DRAG_HOLD_MS) return
        drag.active = true
        setDraggedTab(drag.path)
      }
      const nextTarget = resolveDropTarget(event.clientX, event.clientY, drag.path)
      setDropTarget((previous) =>
        previous?.path === nextTarget?.path && previous?.side === nextTarget?.side
          ? previous
          : nextTarget,
      )
      event.preventDefault()
    }

    const finish = (event: PointerEvent) => {
      const drag = pointerDragRef.current
      if (!drag) return
      pointerDragRef.current = null
      if (!drag.active) return
      setDraggedTab(null)
      setDropTarget(null)
      const target = resolveDropTarget(event.clientX, event.clientY, drag.path)
      // 只有真的发生了"换位"才吞掉这次 click。
      // 手抖几像素（没拖到别的标签上）应当算普通单击，否则单击切标签会被吞掉，
      // 用户会以为界面卡死了（实测 5px 阈值时很常见）。
      if (!target) return
      reorderTab(drag.path, target.path, target.side)
      suppressTabClickRef.current = true
      window.setTimeout(() => {
        suppressTabClickRef.current = false
      }, 0)
    }

    const cancel = () => {
      pointerDragRef.current = null
      setDraggedTab(null)
      setDropTarget(null)
    }

    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [reorderTab])

  const closeTab = (path: string) => {
    if (!path) return
    const index = openPaths.indexOf(path)
    if (index < 0) return
    const next = openPaths.filter((candidate) => candidate !== path)
    const wasActive = path === activeRef.current

    if (wasActive && next.length === 0) {
      // 关掉最后一个标签：先按当前路径落盘（保存函数在第一个 await 前已取好正文），
      // 再把编辑区清空，显示没有纸的空状态。缓存的正文保留，重新打开时还在。
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = null
      }
      if (dirtyRef.current || plainDirtyRef.current) void saveCurrent(true)
      dirtyRef.current = false
      activeRef.current = ''
      setActivePath('')
      setPreview('')
      setOutlineArmed(false)
      setFindOpen(false)
      plainTextRef.current = ''
      setPlainText('')
      setPlainSelection(0)
      setCursorState(null)
      setOutlineHeadings({ path: '', headings: [] })
      editor?.commands.setContent('', { emitUpdate: false } as never)
    }

    setOpenPaths(next)
    if (wasActive && next.length > 0) {
      switchTo(next[Math.min(index, next.length - 1)])
    }
    // 光标/滚动记录留在内存里：本次会话内重新打开这个标签还能回到原位
    if (isExternalTextPath(path)) {
      setExternalTabPaths((previous) =>
        previous.filter((candidate) => candidate !== path),
      )
      delete externalPreparedRef.current[path]
      delete externalTitleRef.current[path]
      delete notesRef.current[path]
      delete frontmatterRef.current[path]
      delete searchTextRef.current[path]
      delete externalMissingRef.current[path]
    }
  }

  const expandTreeForPath = (path: string) => {
    const ancestors = ancestorFolders(path)
    if (ancestors.length === 0) return
    setTreeExpandedKeys((previous) => {
      const next = [...previous]
      let changed = false
      for (const folder of ancestors) {
        if (!next.includes(folder)) {
          next.push(folder)
          changed = true
        }
      }
      return changed ? next : previous
    })
  }

  const createNote = async (parent: string) => {
    // 欢迎页状态下新建只会留在内存里，关掉就没了，所以直接引导去开笔记区。
    if (!notebookRoot && isTauriRuntime()) {
      message.warning('请先打开笔记区：点左上角 mdynote →「打开笔记区」或「新建笔记区」')
      return
    }

    if (notebookRoot) {
      try {
        const filename = uniqueChildPath(items, parent, '未命名.md')
          .split('/')
          .pop()!
          .replace(/\.md$/i, '')
        const entry = await createNoteFile(notebookRoot, parent, filename)
        const item = { ...entryToItem(entry), id: newStableId() }
        const nextItems = [...items, item]
        setItems(nextItems)
        syncMetaFromItems(nextItems)
        notesRef.current[item.path] = ''
        const modified = normalizeInstant(item.modified) || instantString(Date.now())
        frontmatterRef.current[item.path] = { title: '未命名', id: item.id, modified }
        await writeNote(
          notebookRoot,
          item.path,
          joinFrontmatter({ title: '未命名', id: item.id, modified }, ''),
        )
        switchTo(item.path)
        expandTreeForPath(item.path)
        requestRename(item.path)
      } catch (error) {
        message.error(`新建笔记失败：${String(error)}`)
      }
      return
    }

    const path = uniqueChildPath(items, parent, '未命名.md')
    const now = instantString(Date.now())
    const body = ''
    const item: WorkspaceItem = {
      path,
      kind: 'note',
      id: newStableId(),
      title: '未命名',
      created: now,
      modified: now,
      body,
    }
    setItems((previous) => [...previous, item])
    notesRef.current[path] = body
    frontmatterRef.current[path] = { title: '未命名', id: item.id }
    switchTo(path)
    expandTreeForPath(path)
    requestRename(path)
  }

  const createFolder = async (parent: string) => {
    // 欢迎页状态下新建只会留在内存里，关掉就没了，所以直接引导去开笔记区。
    if (!notebookRoot && isTauriRuntime()) {
      message.warning('请先打开笔记区：点左上角 mdynote →「打开笔记区」或「新建笔记区」')
      return
    }

    if (notebookRoot) {
      try {
        const folderName = uniqueChildPath(items, parent, '新建文件夹')
          .split('/')
          .pop()!
        const entry = await createNoteFolder(notebookRoot, parent, folderName)
        const item = { ...entryToItem(entry), id: newStableId() }
        const nextItems = [...items, item]
        setItems(nextItems)
        syncMetaFromItems(nextItems)
        if (settingsRef.current.folderIdsEnabled) {
          await writeWorkspaceFile(
            notebookRoot,
            `${item.path}/${FOLDER_ID_FILE}`,
            item.id as string,
          )
        }
        expandTreeForPath(item.path)
        requestRename(item.path)
      } catch (error) {
        message.error(`新建文件夹失败：${String(error)}`)
      }
      return
    }

    const path = uniqueChildPath(items, parent, '新建文件夹')
    const now = instantString(Date.now())
    setItems((previous) => [
      ...previous,
      {
        path,
        kind: 'folder',
        id: newStableId(),
        title: '新建文件夹',
        created: now,
        modified: now,
      },
    ])
    expandTreeForPath(path)
    requestRename(path)
  }

  // ---------------- 模板（.mdynote/mold/*.md） ----------------

  const refreshTemplates = async () => {
    const root = notebookRootRef.current
    if (!root) {
      setTemplateList([])
      return
    }
    const names = await listWorkspaceFiles(root, TEMPLATE_DIR).catch(() => [])
    setTemplateList(names.map((name) => ({ name, path: templatePath(name) })))
  }

  const openTemplatePicker = async (mode: 'new' | 'insert', folder = '') => {
    if (!notebookRootRef.current) {
      message.info('请先打开笔记区')
      return
    }
    setTemplateMode(mode)
    setTemplateFolder(folder)
    setTemplateLoading(true)
    try {
      await refreshTemplates()
    } finally {
      setTemplateLoading(false)
    }
  }

  const closeTemplatePicker = () => {
    setTemplateMode(null)
    setTemplateFolder('')
  }

  const createNoteFromTemplate = async (template: NoteTemplate) => {
    const root = notebookRootRef.current
    if (!root) return
    try {
      const raw = await readWorkspaceFile(root, template.path)
      const body = splitFrontmatter(raw).body
      const title = templateTitle(template.name)
      const fileName = uniqueChildPath(itemsRef.current, templateFolder, `${title}.md`)
        .split('/')
        .pop()!
        .replace(/\.md$/i, '')
      const entry = await createNoteFile(root, templateFolder, fileName)
      const item = { ...entryToItem(entry), id: newStableId() }
      const nextItems = [...itemsRef.current, item]
      setItems(nextItems)
      syncMetaFromItems(nextItems)
      notesRef.current[item.path] = body
      const modified = normalizeInstant(item.modified) || instantString(Date.now())
      frontmatterRef.current[item.path] = { title, id: item.id, modified }
      await writeNote(root, item.path, joinFrontmatter({ title, id: item.id, modified }, body))
      closeTemplatePicker()
      switchTo(item.path)
      expandTreeForPath(item.path)
      message.success(`已按模板「${title}」新建文件`)
    } catch (error) {
      message.error(`按模板新建失败：${String(error)}`)
    }
  }

  const insertTemplateAtEnd = async (template: NoteTemplate) => {
    const root = notebookRootRef.current
    const path = activeRef.current
    if (!root || !path) {
      message.info('请先打开一篇笔记')
      return
    }
    try {
      const raw = await readWorkspaceFile(root, template.path)
      const body = splitFrontmatter(raw).body
      if (isPlainTextPath(path)) {
        const current = plainTextRef.current
        const next = `${current}${current === '' || current.endsWith('\n') ? '' : '\n\n'}${body}`
        plainTextRef.current = next
        setPlainText(next)
        plainDirtyRef.current = true
        lastEditAtRef.current[path] = Date.now()
      } else if (editorRef.current) {
        editorRef.current
          .chain()
          .focus('end')
          .insertContent(`\n\n${body}`, { contentType: 'markdown' } as never)
          .run()
      }
      closeTemplatePicker()
      message.success(`已插入模板「${templateTitle(template.name)}」`)
    } catch (error) {
      message.error(`插入模板失败：${String(error)}`)
    }
  }

  const saveCurrentAsTemplate = async (name: string, body: string) => {
    const root = notebookRootRef.current
    if (!root) return
    const fileName = buildTemplateFileName(name)
    try {
      await writeWorkspaceFile(root, templatePath(fileName), body)
      await refreshTemplates()
      message.success(`模板已保存：${fileName}`)
    } catch (error) {
      message.error(`保存模板失败：${String(error)}`)
    }
  }

  const deleteTemplate = async (template: NoteTemplate) => {
    const root = notebookRootRef.current
    if (!root) return
    try {
      await deleteNotebookEntry(root, template.path)
      await refreshTemplates()
      message.success(`已删除模板：${templateTitle(template.name)}`)
    } catch (error) {
      message.error(`删除模板失败：${String(error)}`)
    }
  }

  const saveAsMarkdown = (path: string) => {
    const external = isExternalTextPath(path)
    const item = items.find((candidate) => candidate.path === path)
    if (!item && !external) return
    const plain = isPlainEditorPath(path)
    const body =
      path === activeRef.current
        ? plain
          ? plainTextRef.current
          : editor?.getMarkdown() ?? ''
        : notesRef.current[path] ?? ''
    const filename = external
      ? fileNameOf(path)
      : plain
        ? path.split('/').pop() ?? 'note.txt'
        : titleToFilename(item!.title)
    const blob = new Blob([body], {
      type: plain ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    message.success(`已导出 ${filename}`)
  }

  const revealInFileSystem = (path: string) => {
    if (notebookRoot) {
      void revealNotebookPath(notebookRoot, path).catch((error) => {
        message.error(`打开文件管理器失败：${String(error)}`)
      })
      return
    }
    message.info('打开真实笔记区后才能定位文件')
  }

  const saveCurrent = async (silent = false) => {
    const path = activeRef.current
    if (!path) return
    if (
      deletingPathRef.current &&
      (path === deletingPathRef.current || path.startsWith(`${deletingPathRef.current}/`))
    ) {
      return
    }
    // 移动的异步窗口里不要往旧路径保存，避免把刚移走的笔记重新写回原目录。
    if (movingPathRef.current && path === movingPathRef.current) {
      return
    }
    // 冲突还没处理完，先不要自动覆盖磁盘
    if (conflictPathRef.current === path) return
    const isPlain = isPlainEditorPath(path)
    const doc = editor?.state.doc
    const text = plainTextRef.current
    const markSaved = () => {
      if (path !== activeRef.current || notebookRoot !== notebookRootRef.current) return
      if (isPlain) {
        savedText.current = text
        plainDirtyRef.current = plainTextRef.current !== text
      } else if (doc) {
        savedDoc.current = doc
        dirtyRef.current = !editor?.state.doc.eq(doc)
      }
    }
    if (unchanged(isPlain)) {
      markSaved()
      // 独立文件可能已被删除，仍允许用户用 Ctrl+S 主动重建。
      if (isExternalTextPath(path)) {
        if (silent) return
        const change = await readExternalChange(path)
        if (change.stamp.mtime) {
          if (change.changed && activeRef.current === path && unchanged(isPlain)) {
            adoptExternalDisk(path, change.raw ?? '', change.stamp)
          }
          return
        }
        if (activeRef.current !== path || !unchanged(isPlain)) return
      } else if (!silent && notebookRoot) {
        // 笔记文件被外部删除时，自动保存不重建；手动 Ctrl+S 才在原路径重建。
        const exists = await readNoteModified(notebookRoot, path)
          .then(() => true)
          .catch(() => false)
        if (exists) {
          if (metaDirtyRef.current) {
            const pending = metaRef.current
            try {
              await saveNotebookMeta(notebookRoot, pending)
              if (metaRef.current === pending) metaDirtyRef.current = false
            } catch (error) {
              message.error(`保存 meta.yaml 失败：${String(error)}`)
            }
          }
          return
        }
      } else {
        return
      }
    }
    if (isExternalPlainTextPath(path)) {
      const body = plainTextRef.current
      if ((await checkExternalBeforeSave(path, body, silent)) !== 'write') return
      updateSearchText(path, body)
      try {
        await writeMarkdownFile(path, body)
        await recordExternalStamp(path)
        delete externalMissingRef.current[path]
        notesRef.current[path] = body
        markSaved()
        if (!silent) message.success('已保存到文件')
      } catch (error) {
        message.error(`保存文件失败：${String(error)}`)
      }
      return
    }
    if (isExternalMarkdownPath(path) && editor) {
      const body = editor.getMarkdown()
      if ((await checkExternalBeforeSave(path, body, silent)) !== 'write') return
      updateSearchText(path, body)
      try {
        await writeExternalBody(path, body)
        await recordExternalStamp(path)
        delete externalMissingRef.current[path]
        notesRef.current[path] = body
        markSaved()
        if (!silent) message.success('已保存到文件')
      } catch (error) {
        message.error(`保存文件失败：${String(error)}`)
      }
      return
    }
    if (notebookRoot && editor) {
      const plain = isPlainTextPath(path)
      const body = plain ? plainTextRef.current : editor.getMarkdown()
      const sources = plain ? null : editorImageSources(editor)
      const item = items.find((candidate) => candidate.path === path)
      let raw = body
      if (!plain) {
        const frontmatter = {
          ...(frontmatterRef.current[path] ?? {}),
          title: item?.title ?? path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '未命名',
          ...(item?.modified ? { modified: item.modified } : {}),
        }
        frontmatterRef.current[path] = frontmatter
        raw = joinFrontmatter(frontmatter, body)
      }
      updateSearchText(path, body)
      // 冲突判定：mtime 只是快速路径；mtime 变了再用内容哈希确认是否真的改了内容。
      const expectedMtime = fileMtimeRef.current[path]
      const expectedHash = fileHashRef.current[path]
      const diskMtime = await readNoteModified(notebookRoot, path).catch(() => 0)
      if (expectedMtime && diskMtime && diskMtime !== expectedMtime) {
        const diskHash = await readNoteHash(notebookRoot, path).catch(() => '')
        const changed = !expectedHash || !diskHash || diskHash !== expectedHash
        if (changed) {
          const diskRaw = await readNote(notebookRoot, path).catch(() => '')
          const diskBody = plain ? diskRaw : splitFrontmatter(diskRaw).body
          if (autosaveTimerRef.current) {
            window.clearTimeout(autosaveTimerRef.current)
            autosaveTimerRef.current = null
          }
          conflictPathRef.current = path
          setSaveConflict({
            path,
            body: raw,
            diskBody,
            diff: previewConflict(body, diskBody),
          })
          return
        }
        // 内容没变（只是 mtime 变了）→ 更新基准继续保存
        fileMtimeRef.current[path] = diskMtime
        fileHashRef.current[path] = diskHash
      }
      // 以当前磁盘版本的 hash 为基线；旧记录没有 contentHash 时再看 meta。
      const metaContentHash = metaRef.current.notes.find(
        (entry) => entry.path === path,
      )?.contentHash
      const previousHash = fileHashRef.current[path] ?? metaContentHash
      try {
        const nextHash = await hashNoteText(raw)
        const now = instantString(Date.now())
        const contentChanged = previousHash !== undefined && previousHash !== nextHash
        const modified = contentChanged
          ? now
          : normalizeInstant(item?.modified) || instantString(Date.now())
        if (!plain && frontmatterRef.current[path]?.modified !== modified) {
          frontmatterRef.current[path] = {
            ...(frontmatterRef.current[path] ?? {}),
            modified,
          }
          raw = joinFrontmatter(frontmatterRef.current[path], body)
        }
        const written = await writeNote(notebookRoot, path, raw)
        markSaved()
        if (written === false) return
        if (sources) {
          const signature = sources.slice().sort().join('\n')
          const refsKey = `${notebookRoot}::${path}`
          if (imageRefsSignatureRef.current[refsKey] !== signature) {
            void updateImageReferences(notebookRoot, path, sources)
              .then(() => {
                imageRefsSignatureRef.current[refsKey] = signature
              })
              .catch((error) => {
                console.warn('更新图片索引失败：', error)
              })
          }
        }
        await recordFileStamp(notebookRoot, path)
        fileHashRef.current[path] = nextHash
        notesRef.current[path] = body
        if (!plain && doc) {
          docJsonRef.current[path] = { body, json: doc.toJSON() }
        }
        const nextItems = items.map((candidate) => {
          if (candidate.path !== path) return candidate
          const next = applyNoteContentHash(candidate, previousHash, nextHash, modified)
          return plain ? next : { ...next, headerModified: modified }
        })
        setItems(nextItems)
        // 内容保存后立刻写 meta；hash 没变时 modified 不变。
        syncMetaFromItems(nextItems, true)
        if (!silent) message.success('已保存到笔记区')
      } catch (error) {
        message.error(`保存失败：${String(error)}`)
      }
      return
    }
    if (!silent) message.success('还没有打开笔记区，内容只保存在内存里')
  }
  saveCurrentRef.current = saveCurrent

  /** 用磁盘上的版本替换编辑器内容。 */
  const applyDiskVersion = async (root: string, path: string) => {
    const raw = await readNote(root, path)
    const plain = isPlainTextPath(path)
    const parsed = plain ? null : splitFrontmatter(raw)
    const body = plain ? raw : parsed!.body
    notesRef.current[path] = body
    if (plain) {
      frontmatterRef.current[path] = {}
      savedText.current = plainTextRef.current = body
      setPlainText(body)
      setPlainSelection(0)
    } else {
      frontmatterRef.current[path] = parsed!.data
      if (editorRef.current) withSilentCursor(() => loadMarkdownContent(editorRef.current!, body))
    }
    searchTextRef.current[path] = searchTextFor(path, body)
    delete docJsonRef.current[path]
    if (!plain && editorRef.current) {
      editorRef.current.commands.setTextSelection(1)
    }
    await recordFileStamp(root, path)
    dirtyRef.current = false
    plainDirtyRef.current = false
  }

  /** 把某个版本的正文另存为冲突副本，并加进文件树。 */
  const writeConflictCopy = async (
    path: string,
    who: '我的' | '远端',
    buildContent: (title: string) => string,
  ): Promise<string> => {
    const root = notebookRootRef.current
    if (!root) return ''
    const slash = path.lastIndexOf('/')
    const dir = slash >= 0 ? path.slice(0, slash) : ''
    const name = slash >= 0 ? path.slice(slash + 1) : path
    const dot = name.lastIndexOf('.')
    const base = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : '.md'
    const now = instantString(Date.now())
    const stamp = now
      .slice(0, 19)
      .replace('T', ' ')
      .replace(/:/g, '-')
    const title = `${base}（冲突 ${who} ${stamp}）`
    const copyPath = dir ? `${dir}/${title}${ext}` : `${title}${ext}`
    const content = buildContent(title)
    await writeNote(
      root,
      copyPath,
      /\.(md|markdown)$/i.test(copyPath) ? withFrontmatterModified(content, now) : content,
    )
    const item: WorkspaceItem = {
      path: copyPath,
      kind: 'note',
      title,
      ...(/\.(md|markdown)$/i.test(copyPath) ? { headerModified: now } : {}),
      created: now,
      modified: now,
      body: '',
    }
    const nextItems = [...items, item]
    notesRef.current[copyPath] = ''
    searchTextRef.current[copyPath] = searchTextFor(copyPath, '')
    setItems(nextItems)
    syncMetaFromItems(nextItems)
    return title
  }

  /** 外部文件的冲突副本：写在原文件旁边，不进入笔记区文件树。 */
  const writeExternalConflictCopy = async (
    path: string,
    who: '我的' | '远端',
    content: string,
  ): Promise<string> => {
    const parts = splitAbsoluteFile(path)
    if (!parts) return ''
    const name = parts.name
    const dot = name.lastIndexOf('.')
    const base = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    const stamp = instantString(Date.now())
      .slice(0, 19)
      .replace('T', ' ')
      .replace(/:/g, '-')
    const title = `${base}（冲突 ${who} ${stamp}）`
    await writeNote(parts.dir, `${title}${ext}`, content)
    return title
  }

  const resolveConflictOverwrite = async () => {
    const info = saveConflict
    if (!info) return
    const root = notebookRootRef.current
    const external = isExternalTextPath(info.path)
    conflictPathRef.current = ''
    setSaveConflict(null)
    if (external) {
      try {
        await writeMarkdownFile(info.path, info.body)
        cacheExternalFile(info.path, info.body)
        delete docJsonRef.current[info.path]
        delete externalMissingRef.current[info.path]
        await recordExternalStamp(info.path)
        if (info.path === activeRef.current) {
          savedDoc.current = null
          savedText.current = plainTextRef.current
          dirtyRef.current = false
          plainDirtyRef.current = false
        }
        message.success('已用当前内容覆盖磁盘文件')
      } catch (error) {
        message.error(`覆盖失败：${String(error)}`)
      }
      return
    }
    if (!root) return
    try {
      const plain = isPlainTextPath(info.path)
      const modified = instantString(Date.now())
      const content = plain ? info.body : withFrontmatterModified(info.body, modified)
      await writeNote(root, info.path, content)
      if (!plain) {
        try {
          frontmatterRef.current[info.path] = splitFrontmatter(content).data
        } catch {
          /* 解析失败不影响已写入内容 */
        }
      }
      await recordFileStamp(root, info.path)
      savedDoc.current = null
      savedText.current = plainTextRef.current
      dirtyRef.current = false
      plainDirtyRef.current = false
      const nextItems = items.map((item) =>
        item.path === info.path
          ? { ...item, modified, ...(plain ? {} : { headerModified: modified }) }
          : item,
      )
      setItems(nextItems)
      syncMetaFromItems(nextItems)
      message.success('已用当前内容覆盖磁盘文件')
    } catch (error) {
      message.error(`覆盖失败：${String(error)}`)
    }
  }

  const resolveConflictReload = async () => {
    const info = saveConflict
    if (!info) return
    const root = notebookRootRef.current
    const external = isExternalTextPath(info.path)
    conflictPathRef.current = ''
    setSaveConflict(null)
    if (external) {
      try {
        const stamp = await readExternalStamp(info.path)
        const raw = await readMarkdownFile(info.path)
        adoptExternalDisk(info.path, raw, stamp)
        message.info('已加载磁盘上的新版本')
      } catch (error) {
        message.error(`加载磁盘版本失败：${String(error)}`)
      }
      return
    }
    if (!root) return
    try {
      await applyDiskVersion(root, info.path)
      message.info('已加载磁盘上的新版本')
    } catch (error) {
      message.error(`加载磁盘版本失败：${String(error)}`)
    }
  }

  /** 保留磁盘版本，把我的版本另存副本并加载磁盘版本。 */
  const resolveConflictSaveMine = async () => {
    const info = saveConflict
    if (!info) return
    const root = notebookRootRef.current
    const external = isExternalTextPath(info.path)
    conflictPathRef.current = ''
    setSaveConflict(null)
    if (external) {
      try {
        const title = await writeExternalConflictCopy(info.path, '我的', info.body)
        const stamp = await readExternalStamp(info.path)
        const raw = await readMarkdownFile(info.path)
        adoptExternalDisk(info.path, raw, stamp)
        message.success(`已把我的版本另存为「${title}」，当前笔记加载磁盘版本`)
      } catch (error) {
        message.error(`另存冲突副本失败：${String(error)}`)
      }
      return
    }
    if (!root) return
    try {
      const title = await writeConflictCopy(info.path, '我的', () => info.body)
      await applyDiskVersion(root, info.path)
      message.success(`已把我的版本另存为「${title}」，当前笔记加载磁盘版本`)
    } catch (error) {
      message.error(`另存冲突副本失败：${String(error)}`)
    }
  }

  /** 保留我的版本，把磁盘（远端）版本另存副本。 */
  const resolveConflictSaveTheirs = async () => {
    const info = saveConflict
    if (!info) return
    const root = notebookRootRef.current
    const external = isExternalTextPath(info.path)
    conflictPathRef.current = ''
    setSaveConflict(null)
    if (external) {
      try {
        const title = await writeExternalConflictCopy(
          info.path,
          '远端',
          info.diskRaw ?? info.diskBody,
        )
        await writeMarkdownFile(info.path, info.body)
        cacheExternalFile(info.path, info.body)
        delete docJsonRef.current[info.path]
        delete externalMissingRef.current[info.path]
        await recordExternalStamp(info.path)
        if (info.path === activeRef.current) {
          savedDoc.current = null
          savedText.current = plainTextRef.current
          dirtyRef.current = false
          plainDirtyRef.current = false
        }
        message.success(`远端版本已另存为「${title}」，当前笔记保留你的版本`)
      } catch (error) {
        message.error(`另存远端版本失败：${String(error)}`)
      }
      return
    }
    if (!root) return
    try {
      const plain = isPlainTextPath(info.path)
      const title = await writeConflictCopy(info.path, '远端', (copyTitle) =>
        plain ? info.diskBody : joinFrontmatter({ title: copyTitle }, info.diskBody),
      )
      const modified = instantString(Date.now())
      const content = plain ? info.body : withFrontmatterModified(info.body, modified)
      await writeNote(root, info.path, content)
      if (!plain) {
        try {
          frontmatterRef.current[info.path] = splitFrontmatter(content).data
        } catch {
          /* 解析失败不影响已写入内容 */
        }
      }
      await recordFileStamp(root, info.path)
      savedDoc.current = null
      savedText.current = plainTextRef.current
      dirtyRef.current = false
      plainDirtyRef.current = false
      const nextItems = items.map((item) =>
        item.path === info.path
          ? { ...item, modified, ...(plain ? {} : { headerModified: modified }) }
          : item,
      )
      setItems(nextItems)
      syncMetaFromItems(nextItems)
      message.success(`远端版本已另存为「${title}」，当前笔记保留你的版本`)
    } catch (error) {
      message.error(`另存远端版本失败：${String(error)}`)
    }
  }

  // TXT 没有 ProseMirror 事务，这里仍用 plainText 变化做防抖自动保存。
  // Markdown 的自动保存在 onUpdate 里按 900ms 防抖触发。
  useEffect(() => {
    if (!activePath || !isPlainEditorPath(activePath)) return
    const timer = window.setTimeout(() => {
      // 只有真的改过才写盘：切换标签时 plainText 也会变，但那不是编辑
      if (plainDirtyRef.current) void saveCurrentRef.current(true)
    }, 900)
    return () => window.clearTimeout(timer)
  }, [activePath, plainText])

  // 远端同步（Syncthing 等）：轮询已打开标签的磁盘 mtime/hash。
  // - 闲置超过 10 分钟（或无本地改动）：直接把磁盘上的新内容用掉，不弹冲突；
  // - 最近有本地改动：保留现场，保存时仍走冲突弹窗；
  // - 磁盘文件被删除：提示一次，本地内容保留。
  const remoteCheckBody = async () => {
    const root = notebookRootRef.current
    const currentEditor = editorRef.current
    if (!root || !currentEditor || remoteCheckingRef.current || syncCopies.running.current) return
    if (import.meta.env.DEV) {
      const devWindow = window as unknown as Record<string, unknown>
      devWindow.__remoteRuns = ((devWindow.__remoteRuns as number) ?? 0) + 1
    }
    remoteCheckingRef.current = true
    try {
      const paths = openPathsRef.current.filter(
        (path) => path && !isExternalTextPath(path),
      )
      for (const path of paths) {
        if (conflictPathRef.current === path) continue
        try {
          const diskMtime = await readNoteModified(root, path)
          const knownMtime = fileMtimeRef.current[path]
          if (!knownMtime || diskMtime === knownMtime) continue
          const diskHash = await readNoteHash(root, path)
          if (!diskHash) continue
          if (fileHashRef.current[path] === diskHash) {
            // 只是 mtime 变了，内容没动
            fileMtimeRef.current[path] = diskMtime
            continue
          }
          if (path === activeRef.current) {
            if (
              !shouldAdoptRemote({
                dirty: dirtyRef.current || plainDirtyRef.current,
                lastLocalEditAt: lastEditAtRef.current[path] ?? 0,
                now: Date.now(),
              })
            ) {
              const signature = `changed:${diskHash}`
              if (remoteNoticeRef.current[path] !== signature) {
                remoteNoticeRef.current[path] = signature
                message.info(
                  `《${titleForPath(path)}》在磁盘上有新内容；因为有最近的本地改动，保存时会提示冲突`,
                )
              }
              continue
            }
            if (dirtyRef.current || plainDirtyRef.current) continue
            const raw = await readNote(root, path)
            const plain = isPlainTextPath(path)
            const parsed = plain ? null : splitFrontmatter(raw)
            const body = plain ? raw : parsed!.body
            const before = plain ? plainTextRef.current : currentEditor.getMarkdown()
            const cursor = plain ? 0 : currentEditor.state.selection.from
            notesRef.current[path] = body
            if (plain) {
              frontmatterRef.current[path] = {}
              savedText.current = plainTextRef.current = body
              setPlainText(body)
              setPlainSelection(0)
            } else {
              frontmatterRef.current[path] = parsed!.data
              withSilentCursor(() => {
                loadMarkdownContent(currentEditor, body)
                currentEditor.commands.setTextSelection(
                  Math.min(Math.max(1, cursor), currentEditor.state.doc.content.size),
                )
              })
              docJsonRef.current[path] = { body, json: currentEditor.getJSON() }
            }
            fileMtimeRef.current[path] = diskMtime
            fileHashRef.current[path] = diskHash
            dirtyRef.current = false
            plainDirtyRef.current = false
            const diff = plain ? null : previewConflict(before, body)
            message.info(
              diff
                ? `《${titleForPath(path)}》已加载远端更新（第 ${diff.startLine} 行起有改动）`
                : `《${titleForPath(path)}》已加载远端更新`,
            )
            continue
          }
          // 非活动标签：清内存缓存，切过去时直接读磁盘
          delete notesRef.current[path]
          delete docJsonRef.current[path]
          fileMtimeRef.current[path] = diskMtime
          fileHashRef.current[path] = diskHash
          const signature = `changed:${diskHash}`
          if (remoteNoticeRef.current[path] !== signature) {
            remoteNoticeRef.current[path] = signature
            message.info(`《${titleForPath(path)}》已同步远端更新，切到该标签时会读取新内容`)
          }
        } catch (error) {
          if (import.meta.env.DEV) {
            ;(window as unknown as Record<string, unknown>).__remoteLastError = String(error)
          }
          // 读不到文件：按远端删除处理，本地内容保留，只提示一次
          if (remoteNoticeRef.current[path] !== 'deleted') {
            remoteNoticeRef.current[path] = 'deleted'
            message.warning(
              `《${titleForPath(path)}》在磁盘上已被删除；本地标签内容保留，保存会重新创建文件`,
            )
          }
          delete notesRef.current[path]
          delete docJsonRef.current[path]
        }
      }
    } finally {
      remoteCheckingRef.current = false
    }
  }
  remoteCheckRef.current = remoteCheckBody

  useEffect(() => {
    if (!notebookRoot) return
    const timer = window.setInterval(() => {
      void remoteCheckRef.current()
    }, 15000)
    // 切回客户端时立刻查一次，Syncthing 在后台同步过来的改动不用等轮询
    const onFocus = () => {
      void remoteCheckRef.current()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [notebookRoot])

  // 外部打开文件也有兜底轮询/聚焦检查（正常由监听即时触发；没有笔记区时同样生效）。
  useEffect(() => {
    if (!isTauriRuntime() || !hasExternalTabs) return
    const timer = window.setInterval(() => {
      void externalCheckRef.current()
    }, 15000)
    const onFocus = () => {
      void externalCheckRef.current()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [hasExternalTabs])

  // 卸载时清掉挂着的防抖/动画帧。
  useEffect(
    () => () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
      if (previewFrameRef.current) window.cancelAnimationFrame(previewFrameRef.current)
    },
    [],
  )

  // meta.yaml 的延迟写兜底：有 persist=false 的待写改动时，每 3 小时落盘一次。
  useEffect(() => {
    if (!notebookRoot) return
    const timer = window.setInterval(() => {
      if (!metaDirtyRef.current) return
      const root = notebookRootRef.current
      if (!root) return
      void saveNotebookMeta(root, metaRef.current)
        .then(() => {
          metaDirtyRef.current = false
        })
        .catch(() => undefined)
    }, META_AUTOSAVE_INTERVAL)
    return () => window.clearInterval(timer)
  }, [notebookRoot, META_AUTOSAVE_INTERVAL])

  // 关闭应用前尽力把 meta.yaml 的待写改动落盘一次。
  useEffect(
    () => () => {
      if (!metaDirtyRef.current || !notebookRootRef.current) return
      void saveNotebookMeta(notebookRootRef.current, metaRef.current).catch(() => undefined)
    },
    [],
  )

  // 窗口失焦/切到后台时兜底保存当前笔记（只写正文），避免关窗口前最后一段输入丢失。
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current && !plainDirtyRef.current) return
      void saveCurrentRef.current(true)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('blur', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('blur', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const insertMath = (kind: 'inline' | 'block') => {
    if (!editor) return
    editor
      .chain()
      .focus()
      .insertContent({
        type: kind === 'inline' ? 'inlineMath' : 'blockMath',
        attrs: { latex: '' },
      })
      .run()
  }

  const insertImage = async () => {
    const target = editorRef.current
    if (!target) return
    if (isExternalMarkdownPath(activeRef.current)) {
      message.info('独立文件暂不支持插入图片，已有图片会正常显示')
      return
    }
    const root = notebookRootRef.current
    const notePath = activeRef.current
    try {
      if (root && notePath && isTauriRuntime()) {
        const saved = await pickNotebookImage(root, notePath)
        // 文件对话框期间切换了笔记就不再插入，避免相对路径指向错误目录。
        if (!saved || activeRef.current !== notePath) return
        target
          .chain()
          .focus()
          .insertContent({ type: 'image', attrs: { src: saved.path, alt: '' } })
          .run()
        return
      }
      const file = await pickImageFileInBrowser()
      if (file) await imageHandlerRef.current([file])
    } catch (error) {
      message.error(`插入图片失败：${String((error as Error)?.message ?? error)}`)
    }
  }

  const copyImageFromMenu = async (src: string) => {
    const root = notebookRootRef.current
    const notePath = activeRef.current
    if (!root || !notePath) {
      message.info('复制图片需要在桌面端使用')
      return
    }
    try {
      await copyNotebookImage(root, notePath, src)
      message.success('已复制图片')
    } catch (error) {
      message.error(String((error as Error)?.message ?? error))
    }
  }

  const openImageRename = (src: string) => {
    const info = imageNameFromSrc(src)
    setImageRename({ src, draft: info.name, ext: info.ext })
  }

  const commitImageRename = async () => {
    const target = imageRename
    if (!target || imageRenameBusy) return
    const root = notebookRootRef.current
    const notePath = activeRef.current
    if (!root || !notePath) {
      message.info('重命名图片需要在桌面端使用')
      return
    }
    setImageRenameBusy(true)
    try {
      const result = await renameNotebookImage(
        root,
        notePath,
        target.src,
        target.draft,
      )
      const current = editorRef.current
      if (current && !current.isDestroyed) {
        current.commands.command(({ tr, state }) => {
          state.doc.descendants((node, pos) => {
            if (node.type.name === 'image' && node.attrs.src === target.src) {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: result.path })
            }
          })
          return true
        })
      }
      // 其他已打开的笔记在内存里还有旧链接；按索引返回的引用列表同步缓存，
      // 不扫描磁盘，也不会在下一次切换标签时把旧链接写回去。
      for (const reference of result.references) {
        if (reference.note === notePath) continue
        const cached = notesRef.current[reference.note]
        if (cached === undefined) continue
        const next = replaceImageLinkInMarkdown(
          cached,
          reference.oldLink,
          reference.newLink,
        )
        if (next !== cached) {
          notesRef.current[reference.note] = next
          searchTextRef.current[reference.note] = searchTextFor(reference.note, next)
        }
      }
      setImageRename(null)
      message.success(`已重命名为 ${result.filename}`)
    } catch (error) {
      message.error(String((error as Error)?.message ?? error))
    } finally {
      setImageRenameBusy(false)
    }
  }

  const requestRename = (path: string) => {
    if (!path) return
    renameNonceRef.current += 1
    setRenameRequest({ path, nonce: renameNonceRef.current })
  }

  const remapRecord = <Value,>(
    record: Record<string, Value>,
    oldPath: string,
    newPath: string,
  ): Record<string, Value> => {
    const next: Record<string, Value> = {}
    for (const [key, value] of Object.entries(record)) {
      const mapped =
        key === oldPath || key.startsWith(`${oldPath}/`)
          ? `${newPath}${key.slice(oldPath.length)}`
          : key
      next[mapped] = value
    }
    return next
  }

  const renameEntry = async (oldPath: string, name: string): Promise<boolean> => {
    const nextName = name.trim()
    if (!oldPath || !nextName) return false
    const oldItem = items.find((candidate) => candidate.path === oldPath)
    if (!oldItem) return false

    try {
      let newPath = oldPath
      let newTitle = oldItem.title

      if (notebookRoot && isTauriRuntime()) {
        const entry = await renameNotebookEntry(notebookRoot, oldPath, nextName)
        newPath = entry.path
        if (oldItem.kind === 'note') {
          const filename = newPath.split('/').pop() ?? entry.name
          newTitle = /\.(md|markdown)$/i.test(newPath)
            ? filename.replace(/\.[^.]+$/, '')
            : filename
        } else {
          newTitle = entry.title
        }
      } else {
        const parent = parentFolder(oldPath)
        newPath = parent ? `${parent}/${nextName}` : nextName
        if (newPath === oldPath) return true
        newTitle = oldItem.kind === 'note' ? nextName.replace(/\.[^.]+$/, '') : nextName
      }

      const nextItems = items.map((item) => {
        const mapped =
          item.path === oldPath || item.path.startsWith(`${oldPath}/`)
            ? `${newPath}${item.path.slice(oldPath.length)}`
            : item.path
        return {
          ...item,
          path: mapped,
          title: item.path === oldPath ? newTitle : item.title,
          modified:
            item.path === oldPath && item.kind === 'folder'
              ? instantString(Date.now())
              : item.modified,
        }
      })
      setItems(nextItems)
      syncMetaFromItems(nextItems)
      const remappedExpanded = treeExpandedKeys.map((key) =>
        key === oldPath || key.startsWith(`${oldPath}/`)
          ? `${newPath}${key.slice(oldPath.length)}`
          : key,
      )
      setTreeExpandedKeys(remappedExpanded)
      persistUiState({ treeExpanded: remappedExpanded })
      setOutlineCollapsed((previous) => {
        const next: Record<string, string[]> = {}
        for (const [key, value] of Object.entries(previous)) {
          const mapped =
            key === oldPath || key.startsWith(`${oldPath}/`)
              ? `${newPath}${key.slice(oldPath.length)}`
              : key
          next[mapped] = value
        }
        return next
      })
      notesRef.current = remapRecord(notesRef.current, oldPath, newPath)
      frontmatterRef.current = remapRecord(frontmatterRef.current, oldPath, newPath)
      searchTextRef.current = remapRecord(searchTextRef.current, oldPath, newPath)
      cursorByPathRef.current = remapRecord(cursorByPathRef.current, oldPath, newPath)
      scrollByPathRef.current = remapRecord(scrollByPathRef.current, oldPath, newPath)
      if (oldItem.kind === 'note' && notebookRoot && editor) {
        const targetPlain = isPlainTextPath(newPath)
        if (!targetPlain) {
          frontmatterRef.current[newPath] = {
            ...(frontmatterRef.current[newPath] ?? {}),
            title: newTitle,
            ...(oldItem.modified ? { modified: oldItem.modified } : {}),
          }
        }
        let body: string | undefined = notesRef.current[newPath]
        if (body === undefined && oldPath === activeRef.current) {
          body = isPlainTextPath(oldPath)
            ? plainTextRef.current
            : editor.getMarkdown()
        }
        if (body === undefined) {
          try {
            const raw = await readNote(notebookRoot, newPath)
            if (targetPlain) {
              body = raw
            } else {
              const parsed = splitFrontmatter(raw)
              body = parsed.body
              frontmatterRef.current[newPath] = {
                ...parsed.data,
                title: newTitle,
                ...(oldItem.modified ? { modified: oldItem.modified } : {}),
              }
            }
            notesRef.current[newPath] = body
          } catch {
            body = undefined
          }
        }
        if (body !== undefined) {
          notesRef.current[newPath] = body
          searchTextRef.current[newPath] = searchTextFor(newPath, body)
          void writeNote(
            notebookRoot,
            newPath,
            targetPlain
              ? body
              : joinFrontmatter(frontmatterRef.current[newPath], body),
          ).catch((error) => {
            message.error(`重命名后写入标题失败：${String(error)}`)
          })
        }
      }
      setOpenPaths((previous) =>
        previous.map((path) =>
          path === oldPath || path.startsWith(`${oldPath}/`)
            ? `${newPath}${path.slice(oldPath.length)}`
            : path,
        ),
      )
      if (activeRef.current === oldPath || activeRef.current.startsWith(`${oldPath}/`)) {
        const mapped = `${newPath}${activeRef.current.slice(oldPath.length)}`
        activeRef.current = mapped
        setActivePath(mapped)
      }
      const remapMovedPath = (value: string) =>
        value === oldPath || value.startsWith(`${oldPath}/`)
          ? `${newPath}${value.slice(oldPath.length)}`
          : value
      updateMoveHistory((history) =>
        history.map((record) => ({
          from: remapMovedPath(record.from),
          to: remapMovedPath(record.to),
        })),
      )
      message.success('已重命名')
      return true
    } catch (error) {
      message.error(`重命名失败：${String(error)}`)
      return false
    }
  }

  const moveEntry = async (
    path: string,
    targetFolder: string,
    options: { recordHistory?: boolean; undo?: boolean } = {},
  ): Promise<boolean> => {
    const item = items.find((candidate) => candidate.path === path)
    if (!item || (item.kind !== 'note' && item.kind !== 'folder')) return false
    if (parentFolder(path) === targetFolder) return false
    const nextPath = nextNotePath(path, targetFolder)
    if (hasPathConflict(items, path, nextPath)) {
      message.error(
        item.kind === 'folder'
          ? '目标文件夹已有同名文件夹'
          : '目标文件夹已有同名文件',
      )
      return false
    }
    if (movingPathRef.current) return false

    const movingFolder = item.kind === 'folder'
    const containsActive = () =>
      activeRef.current === path || activeRef.current.startsWith(`${path}/`)

    try {
      // 移动前先落盘未保存正文，后端改写图片链接时以磁盘内容为准。
      // 这一步只在拖放结束时执行一次，不在拖拽过程中做任何计算。
      if (containsActive() && dirtyRef.current) {
        if (autosaveTimerRef.current) {
          window.clearTimeout(autosaveTimerRef.current)
          autosaveTimerRef.current = null
        }
        await saveCurrent(true)
      }
      if (containsActive() && autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = null
      }

      movingPathRef.current = path
      let finalPath = nextPath
      const linksByNote = new Map<string, MovedNoteLink[]>()
      if (notebookRoot && isTauriRuntime()) {
        if (movingFolder) {
          const result = await moveNotebookFolder(notebookRoot, path, targetFolder)
          finalPath = result.entry.path
          for (const note of result.notes) {
            linksByNote.set(note.oldPath, note.links)
          }
        } else {
          const result = await moveNotebookEntry(notebookRoot, path, targetFolder)
          finalPath = result.entry.path
          linksByNote.set(path, result.links)
        }
      }

      const remapPath = (candidate: string) =>
        candidate === path || candidate.startsWith(`${path}/`)
          ? `${finalPath}${candidate.slice(path.length)}`
          : candidate

      const nextItems = items.map((candidate) => ({
        ...candidate,
        path: remapPath(candidate.path),
        modified:
          candidate.path === path && movingFolder
            ? instantString(Date.now())
            : candidate.modified,
      }))
      setItems(nextItems)
      syncMetaFromItems(nextItems)
      if (movingFolder) {
        const nextExpanded = treeExpandedKeys.map(remapPath)
        if (targetFolder && !nextExpanded.includes(targetFolder)) {
          nextExpanded.push(targetFolder)
        }
        setTreeExpandedKeys(nextExpanded)
        persistUiState({ treeExpanded: nextExpanded })
      }
      setOutlineCollapsed((previous) => {
        const next: Record<string, string[]> = {}
        for (const [key, value] of Object.entries(previous)) {
          next[remapPath(key)] = value
        }
        return next
      })

      notesRef.current = remapRecord(notesRef.current, path, finalPath)
      frontmatterRef.current = remapRecord(frontmatterRef.current, path, finalPath)
      searchTextRef.current = remapRecord(searchTextRef.current, path, finalPath)
      cursorByPathRef.current = remapRecord(cursorByPathRef.current, path, finalPath)
      scrollByPathRef.current = remapRecord(scrollByPathRef.current, path, finalPath)
      if (notebookRoot) {
        for (const oldNote of linksByNote.keys()) {
          delete imageRefsSignatureRef.current[`${notebookRoot}::${oldNote}`]
        }
      }

      // 已打开过的笔记在内存里还留着旧相对链接；按后端返回的差异同步缓存，
      // 下次切换标签/自动保存时不会把旧链接写回新位置。
      for (const [oldNote, links] of linksByNote) {
        const newNote = remapPath(oldNote)
        const cached = notesRef.current[newNote]
        if (cached === undefined) continue
        let next = cached
        for (const link of links) {
          next = replaceImageLinkInMarkdown(next, link.old, link.new)
        }
        if (next !== cached) {
          notesRef.current[newNote] = next
          searchTextRef.current[newNote] = searchTextFor(newNote, next)
        }
      }

      setOpenPaths((previous) => previous.map(remapPath))
      const oldActive = activeRef.current
      if (oldActive === path || oldActive.startsWith(`${path}/`)) {
        const mapped = remapPath(oldActive)
        activeRef.current = mapped
        setActivePath(mapped)
        const current = editorRef.current
        const links = linksByNote.get(oldActive)
        if (current && !current.isDestroyed && links) {
          for (const link of links) {
            if (link.old === link.new) continue
            current.commands.command(({ tr, state }) => {
              state.doc.descendants((node, position) => {
                if (node.type.name === 'image' && node.attrs.src === link.old) {
                  tr.setNodeMarkup(position, undefined, {
                    ...node.attrs,
                    src: link.new,
                  })
                }
              })
              return true
            })
          }
        }
      }

      if (options.recordHistory !== false) {
        const record: TreeMoveRecord = { from: path, to: finalPath }
        const nextHistory = [...moveHistoryRef.current, record].slice(-100)
        moveHistoryRef.current = nextHistory
        setMoveHistory(nextHistory)
      }
      message.success(
        options.undo
          ? '已撤销移动'
          : `已移动到「${
              targetFolder ? (targetFolder.split('/').pop() ?? targetFolder) : '笔记区根目录'
            }」`,
      )
      return true
    } catch (error) {
      message.error(options.undo ? `撤销移动失败：${String(error)}` : `移动失败：${String(error)}`)
      return false
    } finally {
      movingPathRef.current = ''
    }
  }

  const undoMove = async () => {
    const record = moveHistoryRef.current[moveHistoryRef.current.length - 1]
    if (!record || movingPathRef.current) return
    const item = items.find((candidate) => candidate.path === record.to)
    if (!item || (item.kind !== 'note' && item.kind !== 'folder')) {
      const nextHistory = moveHistoryRef.current.slice(0, -1)
      moveHistoryRef.current = nextHistory
      setMoveHistory(nextHistory)
      message.error('无法撤销移动：文件已被移动、重命名或删除')
      return
    }
    const ok = await moveEntry(record.to, parentFolder(record.from), {
      recordHistory: false,
      undo: true,
    })
    if (!ok) return
    const nextHistory = moveHistoryRef.current.slice(0, -1)
    moveHistoryRef.current = nextHistory
    setMoveHistory(nextHistory)
  }

  const updateMoveHistory = (updater: (history: TreeMoveRecord[]) => TreeMoveRecord[]) => {
    const next = updater(moveHistoryRef.current)
    moveHistoryRef.current = next
    setMoveHistory(next)
  }

  const deleteEntry = (path: string) => {
    const item = items.find((candidate) => candidate.path === path)
    if (!item) return
    Modal.confirm({
      title: item.kind === 'folder' ? '删除文件夹？' : '删除文件？',
      content:
        item.kind === 'folder'
          ? `文件夹「${item.title}」及其中的内容会移动到系统回收站。`
          : `文件「${item.title}」会移动到系统回收站。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        deletingPathRef.current = path
        try {
          if (notebookRoot && isTauriRuntime()) {
            await deleteNotebookEntry(notebookRoot, path)
          }

          const removed = (candidate: string) =>
            candidate === path || candidate.startsWith(`${path}/`)
          const nextItems = items.filter((candidate) => !removed(candidate.path))
          const nextOpenPaths = openPaths.filter((candidate) => !removed(candidate))
          const wasActive = removed(activeRef.current)
          const nextActive =
            nextOpenPaths.find((path) => !isExternalTextPath(path)) ??
            nextItems.find((candidate) => candidate.kind === 'note')?.path ??
            nextOpenPaths.find((path) => isExternalTextPath(path)) ??
            ''

          const withoutRemoved = <Value,>(record: Record<string, Value>) =>
            Object.fromEntries(
              Object.entries(record).filter(([key]) => !removed(key)),
            ) as Record<string, Value>

          notesRef.current = withoutRemoved(notesRef.current)
          frontmatterRef.current = withoutRemoved(frontmatterRef.current)
          searchTextRef.current = withoutRemoved(searchTextRef.current)
          cursorByPathRef.current = withoutRemoved(cursorByPathRef.current)
          scrollByPathRef.current = withoutRemoved(scrollByPathRef.current)

          setItems(nextItems)
          syncMetaFromItems(nextItems)
          setTreeExpandedKeys((previous) =>
            previous.filter((key) => !removed(key)),
          )
          setOutlineCollapsed((previous) => {
            const next: Record<string, string[]> = {}
            for (const [key, value] of Object.entries(previous)) {
              if (!removed(key)) next[key] = value
            }
            return next
          })
          setOpenPaths(nextOpenPaths)

          if (wasActive) {
            activeRef.current = ''
            if (nextActive) {
              if (isExternalTextPath(nextActive)) switchTo(nextActive)
              else await openNote(nextActive)
            } else {
              setActivePath('')
              setOpenPaths([])
              if (editor) withSilentCursor(() => clearEditorContent(editor!))
              setPreview('')
            }
          }
          updateMoveHistory((history) =>
            history.filter(
              (record) =>
                !(record.from === path || record.from.startsWith(`${path}/`)) &&
                !(record.to === path || record.to.startsWith(`${path}/`)),
            ),
          )
          message.success('已移动到系统回收站')
        } catch (error) {
          message.error(`删除失败：${String(error)}`)
        } finally {
          deletingPathRef.current = ''
        }
      },
    })
  }

  const refreshNotebook = async () => {
    if (!notebookRoot) {
      message.info('当前没有打开真实笔记区')
      return
    }
    try {
      const scanned = await scanNotebook(notebookRoot)
      if (notebookRootRef.current !== notebookRoot || syncCopies.running.current) return
      const token = notebookLoadTokenRef.current
      const result = await syncCopies.reconcile(scanned, () => notebookLoadTokenRef.current === token)
      if (!result) return
      const { data, changed } = result
      for (const path of changed) {
        delete notesRef.current[path]
        delete docJsonRef.current[path]
        delete fileHashRef.current[path]
        delete fileMtimeRef.current[path]
        delete imageRefsSignatureRef.current[`${notebookRoot}::${path}`]
        if (path === activeRef.current && !editing()) await applyDiskVersion(notebookRoot, path)
      }
      const loadedMeta = await loadNotebookMeta(notebookRoot)
      const merged = notebookItemsWithMeta(data, loadedMeta)
      const mapped = merged.items
      metaRef.current = merged.meta
      if (!result.compared.has(META_PATH) && needsMetaWrite(loadedMeta, merged.meta)) {
        void saveNotebookMeta(notebookRoot, merged.meta).catch((error) => {
          message.error(`保存 meta.yaml 失败：${String(error)}`)
        })
      }
      const notePaths = new Set(
        mapped.filter((item) => item.kind === 'note').map((item) => item.path),
      )
      const folderPaths = new Set(
        mapped.filter((item) => item.kind === 'folder').map((item) => item.path),
      )
      setTreeExpandedKeys((previous) =>
        previous.filter((path) => folderPaths.has(path)),
      )
      setOutlineCollapsed((previous) => {
        const next: Record<string, string[]> = {}
        for (const [path, value] of Object.entries(previous)) {
          if (notePaths.has(path) || isExternalTextPath(path)) next[path] = value
        }
        return next
      })
      setItems(mapped)

      const prune = <Value,>(record: Record<string, Value>) =>
        Object.fromEntries(
          Object.entries(record).filter(
            ([path]) => notePaths.has(path) || isExternalTextPath(path),
          ),
        ) as Record<string, Value>
      notesRef.current = prune(notesRef.current)
      frontmatterRef.current = prune(frontmatterRef.current)
      searchTextRef.current = prune(searchTextRef.current)
      cursorByPathRef.current = prune(cursorByPathRef.current)
      scrollByPathRef.current = prune(scrollByPathRef.current)

      const nextOpenPaths = openPaths.filter(
        (path) => notePaths.has(path) || isExternalTextPath(path),
      )
      const current = activeRef.current
      if (!isExternalTextPath(current) && !notePaths.has(current)) {
        const nextActive =
          nextOpenPaths.find((path) => !isExternalTextPath(path)) ??
          mapped.find((item) => item.kind === 'note')?.path ??
          ''
        const externalActive = nextOpenPaths.find((path) =>
          isExternalTextPath(path),
        )
        activeRef.current = ''
        setOpenPaths(nextOpenPaths)
        if (nextActive) {
          await openNote(nextActive)
        } else if (externalActive) {
          switchTo(externalActive)
        } else {
          setActivePath('')
          setOpenPaths(nextOpenPaths)
          if (editor) withSilentCursor(() => clearEditorContent(editor!))
          setPreview('')
        }
      } else {
        setOpenPaths(nextOpenPaths.includes(current) ? nextOpenPaths : [current, ...nextOpenPaths])
      }

      const missing = data.entries.filter(
        (entry) => entry.kind === 'note' && notesRef.current[entry.path] === undefined,
      )
      void (async () => {
        for (let index = 0; index < missing.length; index += 8) {
          await Promise.all(
            missing.slice(index, index + 8).map(async (entry) => {
              try {
                const raw = await readNote(data.root, entry.path)
                const parsed = splitFrontmatter(raw)
                notesRef.current[entry.path] = parsed.body
                frontmatterRef.current[entry.path] = parsed.data
                searchTextRef.current[entry.path] = searchTextFor(entry.path, parsed.body)
              } catch {
                // 单个文件读取失败不影响刷新
              }
            }),
          )
          await new Promise((resolve) => window.setTimeout(resolve, 0))
        }
      })()
      message.success(`已刷新，共 ${mapped.length} 个文件/文件夹`)
    } catch (error) {
      message.error(`刷新失败：${String(error)}`)
    }
  }

  itemsRef.current = items

  const getSearchText = useCallback((path: string) => {
    const cached = searchTextRef.current[path]
    if (cached !== undefined) return cached
    const text = searchTextFor(path, notesRef.current[path] ?? '')
    searchTextRef.current[path] = text
    return text
  }, [])

  // 记住窗口位置和大小：只在非最大化/最小化时保存，250ms 防抖，避免拖动时频繁写 localStorage。
  useEffect(() => {
    if (!isTauriRuntime()) return
    let disposed = false
    let timer = 0
    let unlisten: (() => void) | undefined
    const win = (() => {
      try {
        return getCurrentWindow()
      } catch {
        return null
      }
    })()
    if (!win) return
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!disposed) void captureWindowSize()
      }, 250)
    }
    const stops: Array<() => void> = []
    void win
      .onResized(schedule)
      .then((stop) => {
        if (disposed) stop()
        else stops.push(stop)
      })
      .catch(() => undefined)
    void win
      .onMoved(schedule)
      .then((stop) => {
        if (disposed) stop()
        else stops.push(stop)
      })
      .catch(() => undefined)
    unlisten = () => stops.forEach((stop) => stop())
    return () => {
      disposed = true
      window.clearTimeout(timer)
      unlisten?.()
    }
  }, [])

  const changeSettings = (patch: Partial<AppSettings>) => {
    if (
      patch.folderIdsEnabled !== undefined &&
      patch.folderIdsEnabled !== settingsRef.current.folderIdsEnabled
    ) {
      const root = notebookRootRef.current
      if (root) {
        if (patch.folderIdsEnabled) {
          // 复用 meta 里已有的文件夹 id 重建 marker；没有 id 的才生成新 id。
          void ensureFolderIdFiles(
            root,
            itemsRef.current,
            notebookLoadTokenRef.current,
            new Set(),
          )
        } else {
          // 只删 marker，保留 meta 里的文件夹 id，方便以后重新开启时复用。
          void removeFolderIds(root).catch((error) => {
            console.warn('移除 .mdynote-id 失败：', error)
          })
        }
      }
    }
    if (patch.defaultTreeCollapsed !== undefined) {
      setTreeExpandedKeys(
        patch.defaultTreeCollapsed
          ? []
          : items
              .filter((item) => item.kind === 'folder')
              .map((item) => item.path),
      )
    }
    if (patch.defaultOutlineCollapsed !== undefined) {
      setOutlineCollapsed({})
    }
    setSettings((previous) => {
      const next = normalizeSettings({ ...previous, ...patch })
      if (JSON.stringify(next) === JSON.stringify(previous)) return previous
      settingsRef.current = next
      if (notebookRoot) {
        void saveNotebookSettings(notebookRoot, next).catch((error) => {
          message.error(`保存 settings.json 失败：${String(error)}`)
        })
      } else {
        saveSettings(next)
      }
      return next
    })
  }

  const activeParentFolder = () =>
    isExternalTextPath(activeRef.current) ? '' : parentFolder(activeRef.current)
  const actions: Record<ShortcutAction, () => void> = {
    newNote: () => !FILES_ONLY && createNote(activeParentFolder()),
    newFolder: () => !FILES_ONLY && createFolder(activeParentFolder()),
    save: saveCurrent,
    saveAs: () => saveAsMarkdown(activeRef.current),
    closeTab: () => closeTab(activeRef.current),
    togglePreview: () => {
      if (isPlainTextPath(activeRef.current)) {
        message.info('TXT 纯文本没有 Markdown 输出预览')
        return
      }
      const next = !showPreview
      setShowPreview(next)
      if (next && editor) setPreview(editor.getMarkdown())
    },
    toggleOutline: () => setOutlineVisible((value) => !value),
    openSettings: () => setSettingsOpen(true),
    focusBody: () => {
      if (isPlainTextPath(activeRef.current)) {
        plainTextareaRef.current?.focus()
      } else {
        editor?.chain().focus().run()
      }
    },
    renameFile: () => !FILES_ONLY && requestRename(activeRef.current),
    applyTextColor: () => {
      if (editor) toggleEditorTextColor(editor, settings.defaultTextColor)
    },
    applyHighlight: () => {
      if (editor) toggleHighlightColor(editor, settings.defaultHighlightColor)
    },
    clearFormatting: () => {
      if (editor) clearEditorFormatting(editor)
    },
    paragraph: () => editor?.chain().focus().setParagraph().run(),
    heading1: () => editor?.chain().focus().setHeading({ level: 1 }).run(),
    heading2: () => editor?.chain().focus().setHeading({ level: 2 }).run(),
    heading3: () => editor?.chain().focus().setHeading({ level: 3 }).run(),
    heading4: () => editor?.chain().focus().setHeading({ level: 4 }).run(),
    heading5: () => editor?.chain().focus().setHeading({ level: 5 }).run(),
    heading6: () => editor?.chain().focus().setHeading({ level: 6 }).run(),
    insertInlineMath: () => insertMath('inline'),
    insertBlockMath: () => insertMath('block'),
    findInFile: () => setFindOpen(true),
    openGlobalSearch: () => FILES_ONLY ? setFindOpen(true) : setGlobalSearchOpen(true),
  }
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (syncCopies.running.current) return
      for (const definition of SHORTCUT_DEFINITIONS) {
        if (shortcutsEqual(event, settings.shortcuts[definition.id])) {
          event.preventDefault()
          actionsRef.current[definition.id]()
          return
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [settings.shortcuts])

  const visibleTreeItems = useMemo(
    () => filterTreeItems(items, settings),
    [items, settings.showNonMarkdownFiles, settings.showTxtFiles],
  )
  const treeData = useMemo(
    () => buildTree(visibleTreeItems, sortKey, sortOrder),
    [visibleTreeItems, sortKey, sortOrder],
  )
  const editorStyle = {
    '--heading-gap-top': `${settings.headingGapTop}px`,
    '--heading-gap-bottom': `${settings.headingGapBottom}px`,
    '--h1-color': settings.headingColors[0],
    '--h2-color': settings.headingColors[1],
    '--h3-color': settings.headingColors[2],
    '--h4-color': settings.headingColors[3],
    '--h5-color': settings.headingColors[4],
    '--h6-color': settings.headingColors[5],
  } as CSSProperties
  // 标签标题的宽度上限以「字」为单位传给 CSS（1em = 1 个全角字）
  const tabsStyle = {
    '--tab-max-chars': settings.tabMaxChars,
  } as CSSProperties
  const activeIsPlain = isPlainEditorPath(activePath)
  const titleForPath = (path: string) => {
    if (isExternalTextPath(path)) {
      return (
        externalTitleRef.current[path] ??
        path.replace(/\\/g, '/').split('/').pop() ??
        path
      )
    }
    return items.find((candidate) => candidate.path === path)?.title ?? path
  }
  /** 标签悬停用的完整显示名，规则与文件树一致；不向用户展示 Markdown 格式后缀。 */
  const fullNameForPath = (path: string) => {
    const title = isExternalTextPath(path)
      ? externalTitleRef.current[path]
      : items.find((candidate) => candidate.path === path)?.title
    return clientDisplayName(path, title)
  }
  const changePlainFromFind = (
    value: string,
    selectionStart: number,
    selectionEnd: number,
  ) => {
    plainDirtyRef.current = true
    if (activeRef.current) lastEditAtRef.current[activeRef.current] = Date.now()
    plainTextRef.current = value
    setPlainText(value)
    setPlainSelection(selectionStart)
    const path = activeRef.current
    if (path) {
      notesRef.current[path] = value
      searchTextRef.current[path] = searchTextFor(path, value)
      cursorByPathRef.current[path] = selectionStart
    }
    window.requestAnimationFrame(() => {
      const textarea = plainTextareaRef.current
      if (!textarea) return
      textarea.focus()
      textarea.setSelectionRange(selectionStart, selectionEnd)
    })
  }

  const plainStats = useMemo(() => {
    const before = plainText.slice(0, plainSelection)
    const line = before.split('\n').length
    const column = plainSelection - before.lastIndexOf('\n')
    return {
      charCount: plainText.length,
      line,
      column,
      totalLines: plainText ? plainText.split('\n').length : 1,
    }
  }, [plainText, plainSelection])

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#2f6fed',
          borderRadius: 6,
          motion: false,
          fontFamily:
            '"Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
        },
      }}
    >
      <div className="app" style={{ opacity: settings.windowOpacity }}>
        <header
          className={`app-header ${settings.showAppHeader ? '' : 'app-header-minimal'}`}
          data-tauri-drag-region="deep"
        >
          {settings.showAppHeader ? (
            <>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: FILES_ONLY ? [
                    { key: 'open-file', label: '打开文件…' },
                    { key: 'notebook-window', label: '显示笔记区窗口' },
                    { type: 'divider' },
                    { key: 'close', label: '关闭窗口' },
                  ] : [
                    { key: 'new', label: '新建笔记区' },
                    { key: 'open', label: '打开笔记区' },
                    { key: 'open-file', label: '打开文件…' },
                    { type: 'divider' },
                    { key: 'close', label: '关闭' },
                  ],
                  onClick: ({ key }) => {
                    if (key === 'notebook-window') {
                      void invoke('open_notebook_window').catch(error => message.error(`打开笔记区窗口失败：${String(error)}`))
                    } else if (key === 'new') {
                      setNewNotebookOpen(true)
                    } else if (key === 'open') {
                      void handleOpenNotebook()
                    } else if (key === 'open-file') {
                      void handleOpenExternalFile()
                    } else if (key === 'close') {
                      closeClient()
                    }
                  },
                }}
              >
                <button type="button" className="brand" title={FILES_ONLY ? '文件' : '笔记区'}>
                  <img
                    className="brand-icon"
                    src={appIcon}
                    alt=""
                    draggable={false}
                  />
                  mdynote {FILES_ONLY ? <span>独立文件</span> : notebookName && <span>{notebookName}</span>}
                </button>
              </Dropdown>
              <div className="header-spacer" />
              <div className="header-note">{FILES_ONLY ? (activePath ? fileNameOf(activePath) : '') : '所见即所得的MD编辑器'}</div>
            </>
          ) : (
            <div className="header-spacer" />
          )}
          <WindowControls />
        </header>

        <div className="app-body">
          {!FILES_ONLY && <>
          <aside
            className={`sidebar ${sidebarResize.width < 190 ? 'compact' : ''}`}
            style={{ width: sidebarResize.width }}
          >
            <Sidebar
              key={notebookRoot || 'mock'}
              expandedKeys={treeExpandedKeys}
              onExpandedKeysChange={(keys) => {
                setTreeExpandedKeys(keys)
                persistUiState({ treeExpanded: keys })
              }}
              treeData={treeData}
              items={visibleTreeItems}
              activePath={activePath}
              sortKey={sortKey}
              sortOrder={sortOrder}
              onSortKeyChange={(key) => {
                setSortKey(key)
                persistUiState({ sortKey: key })
              }}
              onSortOrderToggle={() => {
                const next = sortOrder === 'asc' ? 'desc' : 'asc'
                setSortOrder(next)
                persistUiState({ sortOrder: next })
              }}
              onOpen={openNote}
              onGlobalSearch={() => setGlobalSearchOpen(true)}
              onNewNote={createNote}
              onNewFolder={createFolder}
              onNewFromTemplate={(folder) => void openTemplatePicker('new', folder)}
              onSaveAs={saveAsMarkdown}
              onReveal={revealInFileSystem}
              renameRequest={renameRequest}
              onRenameEntry={renameEntry}
              onDelete={deleteEntry}
              onMoveNote={moveEntry}
              canUndoMove={moveHistory.length > 0}
              onUndoMove={() => void undoMove()}
              onRefresh={refreshNotebook}
            />
          </aside>

          <div
            className="resize-handle"
            title="拖动调整文件目录宽度"
            onPointerDown={sidebarResize.onPointerDown}
          />
          </>}

          <main className="workspace">
            <div className="workspace-topbar">
              <div
                className={`tabs tabs-${settings.tabMode}`}
                style={tabsStyle}
              >
                {openPaths.map((path) => {
                  return (
                    <div
                      key={path}
                      data-tab-path={path}
                      className={`tab ${path === activePath ? 'active' : ''} ${
                        draggedTab === path ? 'dragging' : ''
                      } ${
                        dropTarget?.path === path ? `drop-${dropTarget.side}` : ''
                      }`}
                      onClick={(event) => {
                        if (suppressTabClickRef.current) {
                          event.preventDefault()
                          event.stopPropagation()
                          return
                        }
                        openNote(path)
                      }}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return
                        const target = event.target as HTMLElement
                        if (target.closest('.tab-close')) return
                        pointerDragRef.current = {
                          path,
                          startX: event.clientX,
                          startY: event.clientY,
                          startedAt: performance.now(),
                          active: false,
                        }
                      }}
                      title={fullNameForPath(path)}
                    >
                      <FileTextOutlined />
                      <span className="tab-title">{titleForPath(path)}</span>
                      <button
                        className="tab-close"
                        draggable={false}
                        onMouseDown={(event) => event.stopPropagation()}
                        title="关闭"
                        onClick={(event) => {
                          event.stopPropagation()
                          closeTab(path)
                        }}
                      >
                        <CloseOutlined />
                      </button>
                    </div>
                  )
                })}
              </div>
              {activePath && !activeIsPlain && (
                <Button
                  size="small"
                  type="text"
                  icon={showPreview ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                  title={showPreview ? '隐藏 Markdown 输出' : '查看 Markdown 输出'}
                  onClick={() => setShowPreview((value) => !value)}
                />
              )}
              <Button
                size="small"
                type="text"
                icon={<SettingOutlined />}
                title="设置"
                onClick={() => setSettingsOpen(true)}
              />
            </div>

            {!activePath ? (
              <div className="editor-empty">
                <div className="editor-empty-title">没有打开的标签</div>
                <div className="editor-empty-hint">
                  {FILES_ONLY ? <Button type="link" onClick={() => void handleOpenExternalFile()}>打开文件…</Button> : '在左侧文件目录中点击一篇笔记打开'}
                </div>
              </div>
            ) : editor ? (
              <>
                {!activeIsPlain && (
                  <Toolbar
                    editor={editor}
                    settings={settings}
                    onDefaultsChange={changeSettings}
                    onInsertMath={insertMath}
                    onInsertImage={FILES_ONLY ? undefined : () => void insertImage()}
                    onInsertTemplate={FILES_ONLY ? undefined : () => void openTemplatePicker('insert')}
                  />
                )}
                <FindBar
                  key={activeIsPlain ? 'plain-find' : 'markdown-find'}
                  editor={editor}
                  open={findOpen}
                  onClose={() => setFindOpen(false)}
                  mode={activeIsPlain ? 'plain' : 'markdown'}
                  plainValue={plainText}
                  plainTextareaRef={plainTextareaRef}
                  onPlainChange={changePlainFromFind}
                />
                {!FILES_ONLY && (isTauriRuntime() || FORCE_WELCOME) && !notebookRoot && (
                  <div className="notebook-guide">
                    <span className="notebook-guide-text">
                      还没有打开笔记区——在这里新建的笔记和所有修改都不会保存
                    </span>
                    <button
                      type="button"
                      className="notebook-guide-btn primary"
                      onClick={() => void handleOpenNotebook()}
                    >
                      打开笔记区
                    </button>
                    <button
                      type="button"
                      className="notebook-guide-btn"
                      onClick={() => setNewNotebookOpen(true)}
                    >
                      新建笔记区
                    </button>
                  </div>
                )}
                <div
                  className={`editor-scroll ${activeIsPlain ? 'plain-editor-scroll' : ''}`}
                  ref={scrollRef}
                  style={activeIsPlain ? undefined : editorStyle}
                  onMouseUpCapture={(event) => {
                    if (!editor || activeIsPlain) return
                    if (event.nativeEvent.button !== 0) return
                    const instance = editor
                    // 1) 拖选一个很窄的字符时，移动距离可能不超过 ProseMirror 的 8px
                    //    "拖拽"阈值，它会把 mouseup 当成单击、把选区收成光标。
                    //    这里在捕获阶段记下 DOM 选区，稍后若被收掉就恢复。
                    let dragged: { from: number; to: number } | null = null
                    try {
                      const selection = document.getSelection()
                      if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
                        const range = selection.getRangeAt(0)
                        const view = instance.view
                        if (
                          view.dom.contains(range.startContainer) &&
                          view.dom.contains(range.endContainer)
                        ) {
                          const from = view.posAtDOM(range.startContainer, range.startOffset)
                          const to = view.posAtDOM(range.endContainer, range.endOffset)
                          if (to > from) dragged = { from, to }
                        }
                      }
                    } catch {
                      dragged = null
                    }
                    // 用 0ms 定时器：PM 在自己的 mouseup 监听里把选区收掉之后才执行，
                    // 且仍在下一帧绘制前恢复，不会看到"选中一下又弹回竖线"。
                    window.setTimeout(() => {
                      try {
                        if (instance.isDestroyed) return
                        if (dragged) {
                          const current = instance.state.selection
                          if (current.empty && current.from >= dragged.from && current.from <= dragged.to) {
                            instance.commands.setTextSelection(dragged)
                            return
                          }
                          if (!current.empty) return
                        }
                        // 2) PM 只在"选区变了"时才把状态同步回 DOM。点击空白处若算出的位置
                        //    恰好等于当前选区，DOM 选区会停在旧位置（元素边界），
                        //    紧接着输入就会跑到末尾。这里强制同步一次。
                        if (!instance.view.hasFocus()) return
                        const anchor = document.getSelection()?.anchorNode
                        const elementsOnly = !anchor || anchor.nodeType === Node.ELEMENT_NODE
                        if (!elementsOnly) return
                        const view = instance.view as unknown as {
                          domSel?: { sync: (force?: boolean) => void }
                        }
                        view.domSel?.sync(true)
                      } catch {
                        // 编辑器已卸载/视图未就绪：忽略
                      }
                    }, 0)
                  }}
                  onMouseDownCapture={(event) => {
                    // 点在正文两侧/下方的空白列：ProseMirror 收不到，按纵坐标算出行尾位置
                    if (!editor || activeIsPlain) return
                    const native = event.nativeEvent
                    if (native.button !== 0) return
                    const target = native.target as HTMLElement | null
                    if (target?.closest('.mdynote-prosemirror')) return
                    // 滚动条上的按下不算
                    const scroller = scrollRef.current
                    if (scroller && native.offsetX > scroller.clientWidth) return
                    const pos = blankAreaPosition(editor.view, {
                      x: native.clientX,
                      y: native.clientY,
                    })
                    if (pos === null) return
                    event.preventDefault()
                    editor.chain().focus().setTextSelection(pos).run()
                  }}
                >
                  {activeIsPlain ? (
                    <div className="paper plain-paper">
                      <textarea
                        ref={plainTextareaRef}
                        className="plain-textarea"
                        value={plainText}
                        spellCheck={false}
                        placeholder="纯文本文件"
                        onChange={(event) => {
                          const value = event.target.value
                          plainDirtyRef.current = true
                          if (activeRef.current) lastEditAtRef.current[activeRef.current] = Date.now()
                          plainTextRef.current = value
                          setPlainText(value)
                          setPlainSelection(event.target.selectionStart)
                          const path = activeRef.current
                          if (path) {
                            notesRef.current[path] = value
                            searchTextRef.current[path] = searchTextFor(path, value)
                            cursorByPathRef.current[path] = event.target.selectionStart
                          }
                        }}
                        onSelect={(event) => {
                          const position = event.currentTarget.selectionStart
                          setPlainSelection(position)
                          if (activeRef.current) {
                            cursorByPathRef.current[activeRef.current] = position
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="paper">
                        <EditorContent editor={editor} />
                      </div>
                      <TableOverlay editor={editor} scrollRef={scrollRef} />
                    </>
                  )}
                </div>
                {!activeIsPlain && showPreview && (
                  <div className="md-preview-wrap">
                    <div className="md-preview-title">
                      Markdown 输出（保存时写进 .md 的内容）
                    </div>
                    <pre className="md-preview">{preview}</pre>
                  </div>
                )}
              </>
            ) : (
              <div className="loading">编辑器加载中…</div>
            )}
          </main>

          {editor && activePath && !activeIsPlain && outlineVisible && (
            <div
              className="resize-handle"
              title="拖动调整大纲宽度"
              onPointerDown={outlineResize.onPointerDown}
            />
          )}

          {editor && activePath && !activeIsPlain && (
            <Outline
              key={`${notebookRoot || 'mock'}::${activePath || 'empty'}`}
              editor={editor}
              headings={
                outlineHeadings.path === activePath
                  ? outlineHeadings.headings
                  : []
              }
              activePos={
                outlineArmed ? cursorState?.activeHeading?.pos ?? null : null
              }
              activeColor={settings.outlineActiveColor}
              notePath={activePath}
              collapsedKeys={outlineCollapsed[activePath]}
              defaultCollapsed={settings.defaultOutlineCollapsed}
              onCollapsedChange={(keys) =>
                setOutlineCollapsed((previous) => ({
                  ...previous,
                  [activePath]: keys,
                }))
              }
              width={outlineResize.width}
              visible={outlineVisible}
              onToggle={() => setOutlineVisible((value) => !value)}
            />
          )}
        </div>

        <StatusBar
          charCount={activeIsPlain ? plainStats.charCount : cursorState?.charCount ?? 0}
          line={activeIsPlain ? plainStats.line : cursorState?.line ?? 1}
          column={activeIsPlain ? plainStats.column : cursorState?.column ?? 1}
          totalLines={
            activeIsPlain ? plainStats.totalLines : cursorState?.totalLines ?? 1
          }
          hint={
            !activePath
              ? '没有打开的标签'
              : notebookRoot
                ? undefined
                : FILES_ONLY ? '独立文件' : '未打开笔记区'
          }
        />

        <Modal
          open={newNotebookOpen}
          title="新建笔记区"
          okText="选择位置并创建"
          cancelText="取消"
          confirmLoading={notebookBusy}
          onOk={() => {
            void handleCreateNotebook()
          }}
          onCancel={() => setNewNotebookOpen(false)}
        >
          <Input
            autoFocus
            value={newNotebookName}
            placeholder="笔记区名称，例如：我的笔记"
            onChange={(event) => setNewNotebookName(event.target.value)}
            onPressEnter={() => {
              void handleCreateNotebook()
            }}
          />
          <div className="setting-desc" style={{ marginTop: 8 }}>
            下一步选择父目录，mdynote 会在其中新建同名文件夹作为笔记区。
          </div>
        </Modal>

        <Modal
          open={Boolean(imageRename)}
          title="重命名图片"
          okText="确定"
          cancelText="取消"
          confirmLoading={imageRenameBusy}
          onOk={() => {
            void commitImageRename()
          }}
          onCancel={() => setImageRename(null)}
        >
          <Input
            autoFocus
            value={imageRename?.draft ?? ''}
            placeholder="图片文件名"
            onChange={(event) => {
              const value = event.target.value
              setImageRename((previous) =>
                previous ? { ...previous, draft: value } : previous,
              )
            }}
            onPressEnter={() => {
              void commitImageRename()
            }}
          />
          <div className="setting-desc" style={{ marginTop: 8 }}>
            扩展名保持不变：.{imageRename?.ext || 'png'}
          </div>
        </Modal>

        {syncCopies.prompt && (
          <SyncConflictModal
            snapshot={syncCopies.prompt.snapshot}
            busy={syncCopies.busy}
            onChoose={syncCopies.prompt.answer}
            onLater={() => syncCopies.prompt?.answer('later')}
          />
        )}
        <Modal
          open={Boolean(saveConflict)}
          title="磁盘上的笔记已被外部修改"
          width={680}
          closable={false}
          maskClosable={false}
          keyboard={false}
          footer={[
            <Button key="mine" onClick={() => void resolveConflictSaveMine()}>
              保存我的版本为副本
            </Button>,
            <Button key="theirs" onClick={() => void resolveConflictSaveTheirs()}>
              保存远端版本为副本
            </Button>,
            <Button key="reload" onClick={() => void resolveConflictReload()}>
              加载磁盘版本
            </Button>,
            <Button
              key="overwrite"
              type="primary"
              danger
              onClick={() => void resolveConflictOverwrite()}
            >
              用我的版本覆盖
            </Button>,
          ]}
        >
          <p style={{ marginBottom: 8 }}>
            <code>{saveConflict?.path}</code>
          </p>
          <p style={{ marginBottom: 8 }}>
            这篇笔记在你编辑期间被其他程序修改过（例如 Syncthing 同步过来的新版本）。
            为避免覆盖别人的改动，自动保存已暂停。
          </p>
          {saveConflict?.diff ? (
            <div className="conflict-diff">
              <div className="conflict-diff-title">
                从第 {saveConflict.diff.startLine} 行开始不同
              </div>
              <div className="conflict-diff-row">
                <span className="conflict-diff-label">我的版本</span>
                <pre>
                  {saveConflict.diff.mine.length > 0
                    ? saveConflict.diff.mine.join('\n')
                    : '（这一段没有内容）'}
                  {saveConflict.diff.mineRemaining > 0
                    ? `\n…还有 ${saveConflict.diff.mineRemaining} 行`
                    : ''}
                </pre>
              </div>
              <div className="conflict-diff-row">
                <span className="conflict-diff-label">磁盘版本</span>
                <pre>
                  {saveConflict.diff.theirs.length > 0
                    ? saveConflict.diff.theirs.join('\n')
                    : '（这一段没有内容）'}
                  {saveConflict.diff.theirsRemaining > 0
                    ? `\n…还有 ${saveConflict.diff.theirsRemaining} 行`
                    : ''}
                </pre>
              </div>
            </div>
          ) : null}
          <p style={{ margin: '10px 0 0' }}>
            「保存我的版本为副本」：把我的内容存成新文件，当前笔记加载磁盘版本；
            「保存远端版本为副本」：保留我的内容，把磁盘内容存成新文件。
          </p>
        </Modal>

        <GlobalSearchModal
          open={globalSearchOpen}
          items={items}
          getBody={(path) => notesRef.current[path] ?? ''}
          getSearchText={getSearchText}
          onOpenNote={openSearchResult}
          onClose={() => setGlobalSearchOpen(false)}
        />

        <TemplatePicker
          open={templateMode !== null}
          mode={templateMode ?? 'insert'}
          templates={templateList}
          loading={templateLoading}
          currentBody={
            templateMode && activePath
              ? isPlainEditorPath(activePath)
                ? plainText
                : editor?.getMarkdown() ?? ''
              : null
          }
          onPick={(template) => {
            if (templateMode === 'new') void createNoteFromTemplate(template)
            else void insertTemplateAtEnd(template)
          }}
          onSaveAsTemplate={(name, body) => saveCurrentAsTemplate(name, body)}
          onDeleteTemplate={(template) => deleteTemplate(template)}
          onClose={closeTemplatePicker}
        />

        <SettingsModal
          open={settingsOpen}
          settings={settings}
          onChange={changeSettings}
          onClose={() => setSettingsOpen(false)}
          initialTab={
            settingsParam === 'colors' ||
            settingsParam === 'filesystem' ||
            settingsParam === 'ui' ||
            settingsParam === 'shortcuts' ||
            settingsParam === 'layout' ||
            settingsParam === 'about'
              ? settingsParam
              : 'ui'
          }
        />

        {imageMenu && (
          <>
            <div
              className="context-menu-backdrop"
              onClick={() => setImageMenu(null)}
              onContextMenu={(event) => {
                event.preventDefault()
                setImageMenu(null)
              }}
            />
            <div
              className="context-menu"
              style={{
                left: Math.min(imageMenu.x, window.innerWidth - 180),
                top: Math.min(imageMenu.y, window.innerHeight - 96),
              }}
            >
              <Menu
                items={[
                  { key: 'copy', label: '复制' },
                  { key: 'rename', label: '重命名' },
                ]}
                onClick={({ key }) => {
                  const menu = imageMenu
                  setImageMenu(null)
                  if (key === 'copy') void copyImageFromMenu(menu.src)
                  if (key === 'rename') openImageRename(menu.src)
                }}
              />
            </div>
          </>
        )}

        {imagePreview && (
          <AntImage
            src={resolveImageSrcRef.current(imagePreview)}
            preview={{
              visible: true,
              src: resolveImageSrcRef.current(imagePreview),
              onVisibleChange: (visible) => {
                if (!visible) setImagePreview(null)
              },
            }}
            style={{ display: 'none' }}
          />
        )}

      </div>

      {booting && <BootSplash />}
    </ConfigProvider>
  )
}
