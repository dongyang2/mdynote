/**
 * 移动端外壳（Android 移植的第一版）。
 *
 * 只做一条主链路：选笔记区 → 列笔记 → 打开 → 编辑 → 自动保存。
 * 桌面端的多标签、侧边栏、右键菜单都不在这里，它们需要为触屏重新设计。
 *
 * 用 ?mobile=1 或 VITE_MOBILE=1 进入。
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { MenuOutlined, ProfileOutlined, SearchOutlined } from '@ant-design/icons'
import { createExtensions } from '../editor/extensions'
import { readEditorState } from '../editor/editorState'
import type { HeadingInfo } from '../editor/editorState'
import { pickNotebookImageAndroid, resolveNotebookImage } from '../core/images'
import {
  registerImage,
  remapImageNotePaths,
  remapImageNotesBatch,
  removeImageNoteReferences,
  syncImageReferences,
} from '../core/imageIndex'
import { hashNoteText, writeNote, writeWorkspaceFile } from '../core/notebook'
import { withFrontmatterId, withFrontmatterModified } from '../core/frontmatter'
import { newStableId } from '../core/ids'
import { emptyMobileUiState, loadMobileUiState, saveMobileUiState } from './mobileUiState'
import type { MobileUiState } from './mobileUiState'
import { emptyMeta, loadNotebookMeta, saveNotebookMeta } from '../core/meta'
import type { NotebookMeta } from '../core/meta'
import { beijingInstant } from '../core/time'
import {
  mergeEntriesWithMeta,
  remapMetaPaths,
  removeMetaPath,
  updateMetaNoteContent,
} from './mobileMeta'
import { computeStablePathMoves } from '../core/pathMoves'
import {
  applyExternalPathMoves,
  remapMetaNotePaths,
  repairMismatchedImageLinks,
} from '../core/pathMoveSync'
import type { NotebookData as CoreNotebookData } from '../core/notebook'
import NoteTree from './NoteTree'
import MobileOutline from './MobileOutline'
import SwipeDrawer from './SwipeDrawer'
import { SortSheet, SortTrigger } from './SortMenu'
import EditorToolbar from './EditorToolbar'
import NoticeDialog, { type NoticeDialogSpec } from './NoticeDialog'
import MobileFindBar from './MobileFindBar'
import { DEFAULT_SORT } from './sort'
import {
  isWelcomePath,
  WELCOME_MOBILE_BODY,
  WELCOME_MOBILE_PATH,
} from './welcomeMobile'
import type { SortState } from './sort'
import { isSearchablePath, renderedPlainText, searchWorkspace } from '../core/search'
import type { WorkspaceItem } from '../core/mockWorkspace'
import { findInDocument, selectFindMatch } from '../editor/find'

/**
 * 把 YAML frontmatter 原样切出来。
 *
 * 不能用「解析→重新序列化」的做法：那会丢注释、重排键序。
 * 这里只做切片，写入时把原文件头一字不改地拼回去。
 */
function splitRawFrontmatter(text: string): { head: string; body: string } {
  const match = /^(\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n){1,2})/.exec(text)
  if (!match) return { head: '', body: text }
  return { head: match[1], body: text.slice(match[1].length) }
}

/** 当前编辑器里的图片链接（和桌面端 editorImageSources 同一份逻辑）。 */
function imageSourcesOf(editor: NonNullable<ReturnType<typeof useEditor>>): string[] {
  const sources: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image' && typeof node.attrs.src === 'string') {
      sources.push(node.attrs.src)
    }
  })
  return sources
}

type DrawerName = 'none' | 'files' | 'outline'

/** 上次打开的那篇，单独缓存在 localStorage：启动时要立刻能读，不等 SAF。 */
/** 形态 1（仅提醒）自动消失时间：看这里（当前 2000 毫秒 = 2 秒）。 */
const INFO_DISMISS_MS = 2000

/** 启动各阶段耗时（performance.now() 毫秒）。CDP 读 window.__mdynoteBootTimings 看启动慢在哪。 */
const bootTimings: Record<string, number> = {}
const markBoot = (name: string) => {
  bootTimings[name] = Math.round(performance.now())
  ;(window as unknown as { __mdynoteBootTimings?: Record<string, number> }).__mdynoteBootTimings =
    bootTimings
}
markBoot('module')

const LAST_NOTE_KEY = 'mdynote:last-note'
/** 上次扫描后的目录缓存：启动时先把树摆出来，扫描结果回来再替换。 */
const TREE_CACHE_KEY = 'mdynote:tree-cache'

interface Entry {
  path: string
  name: string
  title: string
  kind: string
  id: string | null
  /** Markdown frontmatter 里的 modified；旧笔记可能没有。 */
  headerModified?: string | null
  /** Rust 扫描返回的毫秒时间戳，排序要用 */
  created: number
  modified: number
}

interface NotebookData {
  root: string
  name: string
  entries: Entry[]
}

const S = {
  page: {
    fontFamily: "'Noto Sans SC','Microsoft YaHei',system-ui,-apple-system,sans-serif",
    fontSize: 15,
    color: '#2b2721',
    background: '#f5f3ee',
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
  } as const,
  topBar: {
    position: 'sticky',
    top: 0,
    zIndex: 10,
    background: '#fbfaf7',
    borderBottom: '1px solid #ddd6c8',
    padding: '10px 12px',
    display: 'flex',
    alignItems: 'center',
    // 老的 WebView（Chrome 77）不支持 flex gap，用子元素的 margin 兜底
    // 见 .mobile-topbar > * + *（styles.css）
  } as const,
  btn: {
    minHeight: 40,
    padding: '8px 14px',
    borderRadius: 8,
    border: '1px solid #b08a5a',
    background: '#b08a5a',
    color: '#fff',
    fontSize: 14,
    fontWeight: 700,
  } as const,
  btnGhost: {
    minHeight: 40,
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid #c9c0ae',
    background: '#fff',
    color: '#3f3a33',
    fontSize: 14,
    fontWeight: 600,
  } as const,
  hint: { fontSize: 12, color: '#a39a8b' } as const,
  iconBtn: {
    minWidth: 40,
    minHeight: 40,
    padding: '6px 8px',
    borderRadius: 8,
    border: '1px solid #c9c0ae',
    background: '#fff',
    color: '#3f3a33',
    fontSize: 17,
    lineHeight: 1,
  } as const,
  row: {
    padding: '14px 12px',
    borderBottom: '1px solid #eee7d9',
    background: '#fff',
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  } as const,
  title: { fontSize: 15, fontWeight: 600, color: '#2b2721' } as const,
  sub: { fontSize: 11, color: '#a39a8b', wordBreak: 'break-all' } as const,
  // 水平内边距交给 .mobile-editor 里的 .mdynote-prosemirror 统一处理，
  // 这里再加一层会把手机屏宽吃掉两次。
  editorWrap: { flex: 1, overflowY: 'auto', padding: '0 0 96px' } as const,
  input: {
    minHeight: 40,
    padding: '8px 10px',
    borderRadius: 8,
    border: '1px solid #d5ccba',
    fontSize: 15,
    color: '#2b2721',
    background: '#fff',
  } as const,
  status: {
    position: 'fixed',
    left: 0,
    right: 0,
    bottom: 0,
    padding: '6px 12px',
    background: 'rgba(251,250,247,0.95)',
    borderTop: '1px solid #ddd6c8',
    fontSize: 12,
    color: '#6b6459',
  } as const,
} as const


interface MobileSearchRow {
  path: string
  title: string
  badge: string
  snippet: string
  match: 'title' | 'content'
}

/** 搜索结果列表（标题/路径命中 + 正文命中）。复用的就是桌面端那套 core/search.ts。 */
function MobileSearchResults({
  rows,
  progress,
  indexing,
  pending,
  onOpen,
}: {
  rows: MobileSearchRow[]
  progress: { done: number; total: number }
  indexing: boolean
  pending: boolean
  onOpen: (row: MobileSearchRow) => void
}) {
  return (
    <div style={{ padding: '4px 12px 28px' }}>
      {rows.length === 0 ? (
        <div style={{ ...S.sub, padding: '12px 0' }}>
          {pending ? '搜索中…' : indexing ? '标题没有命中，正文还在搜…' : '没有匹配的笔记'}
        </div>
      ) : (
        rows.map((row) => (
          <button
            key={row.path}
            type="button"
            onClick={() => onOpen(row)}
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              border: 'none',
              borderBottom: '1px solid #efe9dd',
              background: 'transparent',
              padding: '10px 0',
              fontFamily: 'inherit',
              color: 'inherit',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  ...S.title,
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {row.title}
              </span>
              <span
                style={{
                  flex: 'none',
                  fontSize: 11,
                  color: '#8a7a5a',
                  border: '1px solid #e0d3b4',
                  borderRadius: 6,
                  padding: '1px 5px',
                }}
              >
                {row.badge}
              </span>
            </div>
            <div
              style={{
                ...S.sub,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {row.path}
            </div>
            {row.match === 'content' ? (
              <div style={{ ...S.sub, whiteSpace: 'normal', wordBreak: 'break-word', marginTop: 2 }}>
                {row.snippet}
              </div>
            ) : null}
          </button>
        ))
      )}
      {rows.length > 0 && indexing ? (
        <div style={{ ...S.sub, paddingTop: 8 }}>
          正在搜索正文…已索引 {progress.done}/{progress.total}
        </div>
      ) : null}
    </div>
  )
}

export default function MobileApp() {
  const [notebook, setNotebook] = useState<NotebookData | null>(null)
  const [activePath, setActivePath] = useState<string | null>(null)
  const [status, setStatus] = useState('选一个笔记区开始')
  // 统一的提醒/确认弹窗：info（自动消失）/ confirm（必须确认）/ confirm-cancel（可取消）
  const [dialog, setDialog] = useState<NoticeDialogSpec | null>(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  /** 新建什么：笔记还是文件夹 */
  const [createKind, setCreateKind] = useState<'note' | 'folder'>('note')
  // 新建到哪里（'' = 根目录）。文件夹行菜单里的「新建笔记」会把它设成该文件夹。
  const [createParent, setCreateParent] = useState('')
  const [query, setQuery] = useState('')
  // 笔记内查找条（标题栏下面那条）。入口是顶栏「大纲」左边的放大镜。
  const [findOpen, setFindOpen] = useState(false)
  // 正文搜索索引：path → 渲染后的纯文本（searchWorkspace 用）。懒加载：只在用户搜索时后台读。
  const [searchVersion, setSearchVersion] = useState(0)
  const searchTextRef = useRef<Map<string, string>>(new Map())
  const searchLoadedRef = useRef<Set<string>>(new Set())
  const searchIndexingRef = useRef(false)
  const searchTokenRef = useRef(0)
  // 编辑中：右侧抽屉的大纲数据，以及左右抽屉的开关
  const [headings, setHeadings] = useState<HeadingInfo[]>([])
  const [activePos, setActivePos] = useState<number | null>(null)
  // 同一时间只允许一个抽屉：用一个联合状态表达，以后再加抽屉也只改这里
  const [drawer, setDrawer] = useState<DrawerName>('none')
  const leftOpen = drawer === 'files'
  const rightOpen = drawer === 'outline'
  const drawerOpen = drawer !== 'none'
  // 浏览态 / 编辑态：默认只浏览，点一次编辑区才进编辑（见 mobile/README.md）
  const [editing, setEditing] = useState(false)
  // 界面记忆：.mdynote/local/ui-state-mobile.json
  const [treeExpanded, setTreeExpanded] = useState<string[] | undefined>([])
  const [outlineCollapsed, setOutlineCollapsed] = useState<Record<string, string[]>>({})
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT)
  const [sortSheetOpen, setSortSheetOpen] = useState(false)

  const openDrawer = (name: Exclude<DrawerName, 'none'>) => setDrawer(name)
  const closeDrawer = () => setDrawer('none')

  const rootRef = useRef<string>('')
  const activeRef = useRef<string | null>(null)
  const saveTimer = useRef(0)
  const dirtyRef = useRef(false)
  // 第一次变脏的时间；连续打字（间隔一直 < 700ms）时靠心跳兜底
  const dirtySinceRef = useRef(0)
  // 每篇笔记的光标 / 滚动位置，和桌面端 ui-state 的 cursor / scroll 对应
  const cursorByPathRef = useRef<Record<string, number>>({})
  const scrollByPathRef = useRef<Record<string, number>>({})
  const uiDirtyRef = useRef(false)
  // notebook 的最新值（乐观更新的回滚快照要用，直接读 state 会拿到旧闭包）
  const notebookRef = useRef<NotebookData | null>(null)
  const movesInFlightRef = useRef(0)
  // 启动时要自动打开的那篇（从 ui-state 读出来暂存，等编辑器就绪）。
  // 必须用 state：ui-state 是异步读完的，ref 变化不会触发下面的恢复 effect。
  const [pendingRestore, setPendingRestore] = useState<string | null>(null)
  // 首启欢迎页：是一篇虚拟笔记（不在磁盘上），用这个标记跳过读盘和写盘
  const [welcomeMode, setWelcomeMode] = useState(false)
  const welcomeRef = useRef(false)
  // 没有上次笔记区时要等编辑器就绪才能塞欢迎页，用 state 触发（ref 不会重渲染）
  const [pendingWelcome, setPendingWelcome] = useState(false)
  // 首屏：恢复完成前什么都不渲染，避免「打开笔记区 → 文件目录 → 笔记」连闪
  const [booting, setBooting] = useState(true)
  // 底部状态条（已保存 / 扫描 xxx ms）是开发用的，正式包里不显示
  const [debugBuild, setDebugBuild] = useState(false)
  // 笔记的 YAML 头，编辑期间不进入编辑器，保存时原样拼回
  const frontmatterRef = useRef('')
  const uiRef = useRef<MobileUiState>(emptyMobileUiState())
  const uiTimer = useRef(0)
  // .mdynote/sync/meta.yaml（和桌面端共用的创建/修改时间）
  const metaRef = useRef<NotebookMeta>(emptyMeta())
  const metaTimer = useRef(0)
  // 图片索引：这次保存的图片链接签名（和上次一样就不重复读改写 images.json）
  const imageRefsSignatureRef = useRef<Record<string, string>>({})
  const outlineCollapsedRef = useRef<Record<string, string[]>>({})
  const editorWrapRef = useRef<HTMLDivElement>(null)
  const topBarRef = useRef<HTMLDivElement>(null)
  // 浏览态「编辑区任意位置横滑」的手势状态
  const bodySwipeRef = useRef({
    active: false,
    axis: '' as '' | 'x' | 'y' | 'table',
    startX: 0,
    startY: 0,
    lastX: 0,
    table: null as HTMLElement | null,
    /** 表格滚到边时手指的位置：之后继续滑的距离才算开抽屉的位移 */
    edgeX: 0,
  })
  // 返回键：是否已经给抽屉压过历史记录 / 是否要忽略自己触发的那次 popstate
  const drawerHistoryPushed = useRef(false)
  const dialogHistoryPushed = useRef(false)
  const dialogRef = useRef<NoticeDialogSpec | null>(null)
  const drawerOpenRef = useRef(false)
  const bootingRef = useRef(true)
  const uiLoadedRef = useRef(false)
  const findOpenRef = useRef(false)
  const editingRef = useRef(false)
  // 我们自己调 history.back() 的次数：对应的 popstate 要忽略（用计数而不是布尔，
  // 免得「弹窗刚关、下一个弹窗立刻弹」时把标志清掉，误关新弹窗）
  const ownBackPops = useRef(0)

  const editor = useEditor({
    extensions: createExtensions({
      // 用 ref 读当前笔记路径：扩展只创建一次，闭包在调用时取最新值
      resolveImageSrc: (src) => resolveNotebookImage(src, rootRef.current, activeRef.current ?? ''),
      // 代码块头部用原生控件：antd 6 的样式在 Chrome 77 上整片失效
      mobile: true,
    }),
    content: '',
    contentType: 'markdown',
    editorProps: {
      attributes: { class: 'mdynote-prosemirror', spellcheck: 'false' },
    },
    onUpdate: () => {
      if (!activeRef.current) return
      dirtyRef.current = true
      if (!dirtySinceRef.current) dirtySinceRef.current = Date.now()
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = 0
        void save()
      }, 700)
    },
  })

  /**
   * 落盘。调用方：输入防抖（700ms）、5 秒心跳、切笔记前、切后台/退出前。
   * 先清 dirty 再写：写入期间如果有新输入，onUpdate 会重新置脏，下一次继续写。
   */
  const save = async () => {
    // 欢迎页是内存里的虚拟笔记，写盘会写到一个不存在的路径上
    if (welcomeRef.current) return
    if (!dirtyRef.current || !editor || !activeRef.current) return
    dirtyRef.current = false
    dirtySinceRef.current = 0
    const path = activeRef.current
    try {
      const body = editor.getMarkdown()
      const metaEntry = metaRef.current.notes.find((note) => note.path === path)
      const currentModified = metaEntry?.modified || beijingInstant(Date.now())
      const candidate = withFrontmatterModified(frontmatterRef.current + body, currentModified)
      const contentHash = await hashNoteText(candidate)
      const changed =
        metaEntry?.contentHash !== undefined && metaEntry.contentHash !== contentHash
      const modified = changed ? beijingInstant(Date.now()) : currentModified
      const content = withFrontmatterModified(candidate, modified)
      await invoke('write_note', {
        root: rootRef.current,
        path,
        content,
      })
      frontmatterRef.current = splitRawFrontmatter(content).head
      // 只有规范化 content hash 变化才推进 modified；哈希和正文一起落盘。
      metaRef.current = updateMetaNoteContent(
        metaRef.current,
        path,
        contentHash,
        modified,
      )
      scheduleMetaFlush()
      // 和桌面端保存时一样：笔记里的图片引用变了就同步 images.json
      const root = rootRef.current
      const imageSources = imageSourcesOf(editor)
      const imageSignature = imageSources.slice().sort().join('\n')
      const imageKey = `${root}::${path}`
      if (root && imageRefsSignatureRef.current[imageKey] !== imageSignature) {
        void syncImageReferences(root, path, imageSources)
          .then(() => {
            imageRefsSignatureRef.current[imageKey] = imageSignature
          })
          .catch(() => undefined)
      }
      setStatus(`已保存 ${new Date().toLocaleTimeString()}`)
      // 正文变了：下次搜索重新读这篇
      forgetSearchNote(path)
    } catch (e) {
      // 写失败要重新置脏，否则这次修改就永远丢了
      dirtyRef.current = true
      showError(String(e))
      setStatus('保存失败')
    }
  }

  // ---- 界面记忆：树展开 / 大纲折叠，写进 .mdynote/local/ui-state-mobile.json ----
  // 和桌面端那份 ui-state.json 分开，格式也不共享。
  const applyUiState = (loaded: MobileUiState | null) => {
    uiRef.current = loaded ?? emptyMobileUiState()
    cursorByPathRef.current = { ...(uiRef.current.cursor ?? {}) }
    scrollByPathRef.current = { ...(uiRef.current.scroll ?? {}) }
    outlineCollapsedRef.current = uiRef.current.outlineCollapsed
    setTreeExpanded(uiRef.current.treeExpanded ?? [])
    setOutlineCollapsed(uiRef.current.outlineCollapsed)
    setSort({
      key: uiRef.current.sortKey ?? DEFAULT_SORT.key,
      order: uiRef.current.sortOrder ?? DEFAULT_SORT.order,
    })
  }

  const flushUiState = () => {
    if (uiTimer.current) {
      window.clearTimeout(uiTimer.current)
      uiTimer.current = 0
    }
    const root = rootRef.current
    if (!root) return
    void saveMobileUiState(root, uiRef.current).catch(() => undefined)
  }

  const persistUi = (patch: Partial<MobileUiState>) => {
    const root = rootRef.current
    if (!root) return
    uiRef.current = { ...uiRef.current, ...patch }
    // root 和状态快照都固定进闭包：400ms 内可能已经换区，不能用那时候的 rootRef
    const snapshot = uiRef.current
    if (uiTimer.current) window.clearTimeout(uiTimer.current)
    uiTimer.current = window.setTimeout(() => {
      uiTimer.current = 0
      void saveMobileUiState(root, snapshot).catch(() => undefined)
    }, 400)
  }

  // ---- meta.yaml：创建/修改时间，全端共用 ----
  const flushMeta = async () => {
    if (metaTimer.current) {
      window.clearTimeout(metaTimer.current)
      metaTimer.current = 0
    }
    const root = rootRef.current
    if (!root) return
    try {
      await saveNotebookMeta(root, metaRef.current)
    } catch {
      /* 写不进去下次再写，不能因为 meta 丢掉这次保存 */
    }
  }

  const scheduleMetaFlush = () => {
    if (metaTimer.current) window.clearTimeout(metaTimer.current)
    metaTimer.current = window.setTimeout(() => {
      metaTimer.current = 0
      void flushMeta()
    }, 2000)
  }

  /** 扫描结果 + meta.yaml 合并：时间取 meta（安卓扫不到文件时间），并写回规范化的 meta。 */
  const adoptMeta = (entries: Entry[], meta: NotebookMeta, root: string): Entry[] => {
    const merged = mergeEntriesWithMeta(entries, meta)
    metaRef.current = merged.meta
    void saveNotebookMeta(root, merged.meta).catch(() => undefined)
    return merged.entries
  }

  /**
   * 外部（文件管理器 / 同步）改了笔记/文件夹路径：按稳定 ID 找移动，修被移动笔记里的图片链接、
   * 索引，remap ui-state。**很快**：只读被移动的那几篇。返回重映射后的 meta。
   */
  const reconcileMoves = async (
    root: string,
    data: NotebookData,
    meta: NotebookMeta,
    knownMoves?: ReturnType<typeof computeStablePathMoves>,
  ): Promise<NotebookMeta> => {
    const moves = knownMoves ?? computeStablePathMoves(meta, data as unknown as CoreNotebookData)
    const notePairs = Array.from(moves.note.entries())
    const folderPairs = Array.from(moves.folder.entries())
    const pairs = [...notePairs, ...folderPairs]
    let nextMeta = meta
    const previousActive = activeRef.current
    if (pairs.length > 0) {
      const { changed } = await applyExternalPathMoves(root, notePairs)
      nextMeta = remapMetaNotePaths(meta, pairs)
      remapMobileUiStatePaths(pairs)
      if (changed) showConfirm('检测到文件已被移动，图片链接已更新')
    }
    // 当前打开的那篇被外部移动了：重新读一遍（没修改时），别让编辑器里还是旧链接
    if (previousActive && activeRef.current && activeRef.current !== previousActive && !dirtyRef.current) {
      const entry = data.entries.find((item) => item.path === activeRef.current)
      if (entry && editor && !welcomeRef.current) {
        activeRef.current = previousActive
        await openNote(entry)
      }
    }
    return nextMeta
  }

  /**
   * **慢**（R17 上约 4 秒，要读上百篇笔记）：同步进来的笔记里「图片链接和图片实际位置对不上」才修。
   * 启动/刷新时不要挡在目录前面，放后台（延时）做。
   */
  const repairMismatches = async (root: string, data: NotebookData) => {
    const repairs = await repairMismatchedImageLinks(
      root,
      new Set(data.entries.map((entry) => entry.path)),
      { skip: new Set([activeRef.current ?? '']) },
    ).catch(() => [])
    if (repairs.length > 0) {
      showConfirm('检测到图片链接与图片位置不一致，已自动修正')
    }
  }

  /** 外部（文件管理器 / 同步）改了笔记/文件夹路径：修图片链接、索引、meta、ui-state，并提示。 */
  const reconcileExternalChanges = async (
    root: string,
    data: NotebookData,
    meta: NotebookMeta,
  ): Promise<NotebookMeta> => {
    const nextMeta = await reconcileMoves(root, data, meta)
    await repairMismatches(root, data)
    return nextMeta
  }

  /** 外部移动后，把移动端界面记忆里的路径一起换掉（光标/滚动/上次笔记/大纲折叠/展开）。 */
  const remapMobileUiStatePaths = (pairs: Array<[string, string]>) => {
    const remap = (path: string) => {
      for (const [from, to] of pairs) {
        if (path === from) return to
        if (path.startsWith(`${from}/`)) return to + path.slice(from.length)
      }
      return path
    }
    const current = uiRef.current
    const next: MobileUiState = {
      ...current,
      ...(current.activePath ? { activePath: remap(current.activePath) } : {}),
      outlineCollapsed: Object.fromEntries(
        Object.entries(current.outlineCollapsed).map(([key, value]) => [remap(key), value]),
      ),
      ...(current.cursor
        ? {
            cursor: Object.fromEntries(
              Object.entries(current.cursor).map(([key, value]) => [remap(key), value]),
            ),
          }
        : {}),
      ...(current.scroll
        ? {
            scroll: Object.fromEntries(
              Object.entries(current.scroll).map(([key, value]) => [remap(key), value]),
            ),
          }
        : {}),
      ...(current.treeExpanded ? { treeExpanded: current.treeExpanded.map(remap) } : {}),
    }
    uiRef.current = next
    setTreeExpanded(next.treeExpanded ?? [])
    setOutlineCollapsed(next.outlineCollapsed)
    cursorByPathRef.current = { ...(next.cursor ?? {}) }
    scrollByPathRef.current = { ...(next.scroll ?? {}) }
    const active = activeRef.current
    if (active) {
      const mapped = remap(active)
      if (mapped !== active) {
        activeRef.current = mapped
        setActivePath(mapped)
      }
    }
    persistUi(next)
  }

  /** 直接改列表（ref 同步更新），供创建 / 重命名 / 删除这些已知结果的操作用，避免全量扫描。 */
  const setEntriesNow = (entries: Entry[]) => {
    const current = notebookRef.current
    if (!current) return
    const next = { ...current, entries }
    notebookRef.current = next
    setNotebook(next)
  }

  /** 操作完成后：entries 合并 meta 并落盘（adoptMeta 会写 meta.yaml），不扫描目录。 */
  const commitEntries = (entries: Entry[]) => {
    const root = rootRef.current
    const current = notebookRef.current
    if (!root || !current) return
    setEntriesNow(adoptMeta(entries, metaRef.current, root))
  }

  const updateTreeExpanded = (next: string[]) => {
    setTreeExpanded(next)
    persistUi({ treeExpanded: next })
  }

  const updateSort = (next: SortState) => {
    setSort(next)
    persistUi({ sortKey: next.key, sortOrder: next.order })
  }

  const updateOutlineCollapsed = (keys: string[]) => {
    const path = activeRef.current
    if (!path) return
    const next = { ...outlineCollapsedRef.current, [path]: keys }
    outlineCollapsedRef.current = next
    // 折叠过的笔记不再需要旧记录，空数组也要留着，表示「用户手动全展开」
    setOutlineCollapsed(next)
    persistUi({ outlineCollapsed: next })
  }

  // ---- 安卓返回键 ----
  // MainActivity 打开了 Wry 的 handleBackNavigation，返回键会先退 WebView 历史。
  // 抽屉打开时压一条记录，返回键就变成「关抽屉」而不是「退出应用」；
  // 用遮罩/✕ 关掉时要把这条记录退回去，否则下一次返回键会白按一下。
  useEffect(() => {
    if (drawerOpen) {
      if (!drawerHistoryPushed.current) {
        window.history.pushState({ mdynoteDrawer: true }, '')
        drawerHistoryPushed.current = true
      }
      return
    }
    if (drawerHistoryPushed.current) {
      drawerHistoryPushed.current = false
      ownBackPops.current += 1
      window.history.back()
    }
  }, [drawerOpen])

  /** 安卓返回键由 MainActivity 直接问前端（原生 goBack 在 R17 的 WebView 77 上会崩，
   *  见 MainActivity.onWebViewCreate）。true = 已消费（关了弹窗/抽屉），false = 交给系统退出。 */
  useEffect(() => {
    drawerOpenRef.current = drawerOpen
  }, [drawerOpen])

  useEffect(() => {
    findOpenRef.current = findOpen
  }, [findOpen])

  useEffect(() => {
    editingRef.current = editing
  }, [editing])

  useEffect(() => {
    const handleBack = () => {
      const current = dialogRef.current
      if (current) {
        // 必须确认的弹窗：返回键不生效（但也不算「已消费」？算——不能退出 App）
        if (current.kind !== 'confirm') {
          if (current.kind === 'confirm-cancel') current.onCancel?.()
          dialogRef.current = null
          setDialog(null)
        }
        return true
      }
      // 文件树的长按菜单 / 重命名对话框（NoteTree 里注册）优先于抽屉
      const treeBack = (window as unknown as { __mdynoteHandleTreeBack?: () => boolean })
        .__mdynoteHandleTreeBack
      if (treeBack && treeBack()) return true
      // 笔记内查找条：返回键先关它
      if (findOpenRef.current) {
        setFindOpen(false)
        return true
      }
      // 编辑态：返回键退出到浏览态（收起键盘；输入法显示时第一次返回先被系统拿去收键盘，
      // 再按一次才走到这里——见 mobile/README「返回键」）
      if (editingRef.current) {
        setEditing(false)
        return true
      }
      if (drawerOpenRef.current) {
        closeDrawer()
        return true
      }
      return false
    }
    const globalWindow = window as unknown as { __mdynoteHandleBack?: () => boolean }
    globalWindow.__mdynoteHandleBack = handleBack
    return () => {
      if (globalWindow.__mdynoteHandleBack === handleBack) delete globalWindow.__mdynoteHandleBack
    }
  }, [])

  // 弹窗也占一条历史记录：返回键先交给弹窗处理（按形态决定关不关）
  useEffect(() => {
    dialogRef.current = dialog
    if (dialog) {
      if (!dialogHistoryPushed.current) {
        window.history.pushState({ mdynoteDialog: true }, '')
        dialogHistoryPushed.current = true
      }
      return
    }
    if (dialogHistoryPushed.current) {
      dialogHistoryPushed.current = false
      ownBackPops.current += 1
      window.history.back()
    }
  }, [dialog])

  // 形态 1：过一会儿自动消失（返回键那一路在 popstate 里处理）
  useEffect(() => {
    if (!dialog || dialog.kind !== 'info') return
    const timer = window.setTimeout(() => setDialog(null), dialog.autoDismissMs ?? INFO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [dialog])

  useEffect(() => {
    const onPop = () => {
      if (ownBackPops.current > 0) {
        ownBackPops.current -= 1
        return
      }
      // 弹窗优先于抽屉
      const currentDialog = dialogRef.current
      if (currentDialog) {
        if (currentDialog.kind === 'confirm') {
          // 「必须确认」：返回键不生效，补回历史记录，防再按一次直接退出 App
          window.history.pushState({ mdynoteDialog: true }, '')
          dialogHistoryPushed.current = true
          return
        }
        dialogHistoryPushed.current = false
        if (currentDialog.kind === 'confirm-cancel') currentDialog.onCancel?.()
        dialogRef.current = null
        setDialog(null)
        return
      }
      if (!drawerHistoryPushed.current) return
      drawerHistoryPushed.current = false
      closeDrawer()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const openNotebook = async () => {
    setBusy(true)
    // 换区前先把上一个笔记区还没落盘的界面记忆写完，否则会丢
    flushUiState()
    try {
      setStatus('打开目录选择器…')
      const data = await invoke<NotebookData | null>('open_notebook')
      if (!data) {
        setStatus('已取消')
        return
      }
      rootRef.current = data.root
      // 记住根（SAF 的 FsUri JSON）。存 Rust 侧而不是 localStorage：
      // 重装 APK 会清掉 WebView 存储，导致每次启动都要重选目录。
      try {
        await invoke('save_notebook_root', { root: data.root })
      } catch {
        /* 存不下来不影响本次使用 */
      }
      welcomeRef.current = false
      setWelcomeMode(false)
      const loadedMeta = await loadNotebookMeta(data.root)
      let reconciledMeta = loadedMeta
      try {
        reconciledMeta = await reconcileExternalChanges(data.root, data, loadedMeta)
      } catch {
        /* 外部对账失败不影响打开 */
      }
      setNotebook({ ...data, entries: adoptMeta(data.entries, reconciledMeta, data.root) })
      // 换区后回到列表：旧的 activePath 属于上一个笔记区，留着会把内容写错地方
      activeRef.current = null
      setActivePath(null)
      // 启动缓存也是旧笔记区的路径，一起清掉，否则下次启动会去读一个不存在的笔记
      window.localStorage.removeItem(LAST_NOTE_KEY)
      setPendingRestore(null)
      closeDrawer()
      void loadMobileUiState(data.root).then(applyUiState)
      setStatus(`${data.name}：${data.entries.filter((e) => e.kind === 'note').length} 篇`)
    } catch (e) {
      showError(String(e))
      setStatus('打开失败')
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    const root = rootRef.current
    if (!root) return
    // 先把内存里的 meta 落盘，再整份读回来：别让旧文件把刚更新的修改时间盖掉
    await flushMeta()
    const [data, meta] = await Promise.all([
      invoke<NotebookData>('scan_notebook', { root }),
      loadNotebookMeta(root),
    ])
    // 还有移动没落盘：这次扫描可能是移动前的快照，别拿它盖掉乐观更新的列表
    if (movesInFlightRef.current > 0) return
    let moves: ReturnType<typeof computeStablePathMoves> | null = null
    try {
      moves = computeStablePathMoves(meta, data as unknown as CoreNotebookData)
    } catch {
      moves = null
    }
    // 目录先给界面，外部移动/链接修复后台做
    setNotebook({ ...data, entries: adoptMeta(data.entries, meta, root) })
    if (moves) {
      try {
        await reconcileMoves(root, data, meta, moves)
      } catch {
        /* 外部对账失败不影响刷新列表 */
      }
    }
    window.setTimeout(() => {
      void repairMismatches(root, data).catch(() => undefined)
    }, 2000)
    // 回到前台时磁盘上的正文可能被别的设备改了：正文索引整份作废（下次搜索重读）
    invalidateSearchIndex()
  }

  /** 把 from 开头的路径换成 to（移动文件夹时子孙路径要一起换）。 */
  const remapPath = (path: string, from: string, to: string) => {
    if (path === from) return to
    if (path.startsWith(`${from}/`)) return to + path.slice(from.length)
    return path
  }

  const createEntry = async () => {
    const name = newName.trim()
    if (!name) return
    if (name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) {
      showError('名称不能包含 / \\ : * ? " < > |')
      return
    }
    setBusy(true)
    try {
      const root = rootRef.current
      if (createKind === 'folder') {
        const created = await invoke<Entry>('create_folder', {
          root,
          parent: createParent,
          name,
        })
        // 给新文件夹写稳定 ID（和桌面端 .mdynote-id 一个格式），外部移动时才认得出
        const folderId = newStableId()
        try {
          await writeWorkspaceFile(root, `${created.path}/.mdynote-id`, folderId)
        } catch {
          /* 写不进去不影响创建 */
        }
        setNewName('')
        setCreating(false)
        if (createParent) {
          updateTreeExpanded(Array.from(new Set([...(treeExpanded ?? []), createParent])))
        }
        setCreateParent('')
        // 后端已经回了新条目，直接插进列表（整棵目录扫描要几秒，不必等它）
        commitEntries([
          ...(notebookRef.current?.entries ?? []),
          { ...created, id: folderId },
        ])
        // 列表按创建时间升序时新文件夹排在最下面：顺手把它滚进视野，别让人觉得没反应
        window.setTimeout(() => {
          const row = document.querySelector(`[data-path="${created.path.replace(/"/g, '\\"')}"]`)
          row?.scrollIntoView({ block: 'nearest' })
        }, 80)
        setStatus(`已新建文件夹「${name}」`)
        return
      }
      const created = await invoke<Entry>('create_note', {
        root,
        parent: createParent,
        name,
      })
      // 新笔记补上 frontmatter 稳定 ID 和 modified（桌面端做同样的事）
      const noteId = newStableId()
      const nowMs = Date.now()
      const modified = beijingInstant(nowMs)
      try {
        await writeNote(
          root,
          created.path,
          withFrontmatterModified(withFrontmatterId('', noteId), modified),
        )
      } catch {
        /* 写不进去不影响创建 */
      }
      const noteEntry: Entry = { ...created, id: noteId, headerModified: modified, modified: nowMs }
      setNewName('')
      setCreating(false)
      setCreateParent('')
      commitEntries([...(notebookRef.current?.entries ?? []), noteEntry])
      // 新建完直接打开：手机上再回目录里点一次太绕
      closeDrawer()
      await openNote(noteEntry)
      setStatus(`已新建「${created.title}」`)
    } catch (e) {
      showError(String(e))
      setStatus('新建失败')
    } finally {
      setBusy(false)
    }
  }

  /** 从文件夹的行菜单 / 抽屉的「新建」进来：记下目标文件夹和类型再弹输入框。 */
  const startCreateIn = (folderPath: string, kind: 'note' | 'folder' = 'note') => {
    setCreateParent(folderPath)
    setCreateKind(kind)
    setNewName('')
    setCreating(true)
  }

  const renameEntry = async (entry: Entry, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    setBusy(true)
    try {
      const root = rootRef.current
      const updated = await invoke<Entry>('rename_entry', {
        root,
        path: entry.path,
        name: trimmed,
      })
      const from = entry.path
      const to = updated.path
      const remap = (path: string) => remapPath(path, from, to)
      // 直接改列表：重命名只影响这一个条目（文件夹则连带子孙），不用重扫整棵目录
      const nextEntries = (notebookRef.current?.entries ?? []).map((item) => {
        if (item.path === from) {
          return {
            ...item,
            path: to,
            name: updated.name,
            title: updated.title,
            id: updated.id ?? item.id,
          }
        }
        if (item.path.startsWith(`${from}/`)) return { ...item, path: remap(item.path) }
        return item
      })
      metaRef.current = remapMetaPaths(metaRef.current, from, to)
      void remapImageNotePaths(root, from, to).catch(() => undefined)
      // 当前打开的笔记（在重命名的文件夹里也算）路径要跟着换，否则保存会往旧路径再建一个文件
      remapMobileUiStatePaths([[from, to]])
      commitEntries(nextEntries)
      setStatus(`已重命名为「${trimmed}」`)
    } catch (e) {
      showError(String(e))
      setStatus('重命名失败')
    } finally {
      setBusy(false)
    }
  }

  const deleteEntry = async (entry: Entry) => {
    setBusy(true)
    try {
      const root = rootRef.current
      await invoke('delete_entry', { root, path: entry.path })
      metaRef.current = removeMetaPath(metaRef.current, entry.path)
      void removeImageNoteReferences(root, entry.path).catch(() => undefined)
      // 删的正好是打开着的这篇：清掉 activePath，否则下次输入会把文件写回来
      if (activeRef.current === entry.path) {
        activeRef.current = null
        setActivePath(null)
        dirtyRef.current = false
        frontmatterRef.current = ''
        window.localStorage.removeItem(LAST_NOTE_KEY)
        persistUi({ activePath: '' })
      }
      // 本地删条目，不用重扫目录
      const removed = entry.path
      commitEntries(
        (notebookRef.current?.entries ?? []).filter(
          (item) => item.path !== removed && !item.path.startsWith(`${removed}/`),
        ),
      )
      setStatus(`已删除「${entry.name}」`)
    } catch (e) {
      showError(String(e))
      setStatus('删除失败')
    } finally {
      setBusy(false)
    }
  }

  /**
   * 移动：**UI first**。
   *
   * R17 上一次移动要好几秒（后端读字节→写新文件→删源文件，完了还要重扫目录）。
   * 等它做完再刷界面，用户看到的是「点了没反应」。所以这里先把列表里的路径改掉，
   * 界面立刻就是移动后的样子，真正的移动在后台跑；失败再回滚 + 报错。
   */
  const moveEntry = (entry: Entry, targetFolder: string) => {
    const name = entry.path.split('/').pop() ?? entry.name
    const newPath = targetFolder ? `${targetFolder}/${name}` : name
    if (newPath === entry.path) return

    const previousActive = activeRef.current
    const wasActive = previousActive === entry.path
    const activeInside =
      !!previousActive &&
      (previousActive === entry.path || previousActive.startsWith(`${entry.path}/`))
    const snapshot = notebookRef.current?.entries ?? []
    const remap = (path: string) => remapPath(path, entry.path, newPath)

    // 1) 先改界面：列表、展开状态、大纲折叠、光标/滚动记忆的键全跟着换
    setEntriesNow(
      (notebookRef.current?.entries ?? []).map((item) =>
        item.path === entry.path || item.path.startsWith(`${entry.path}/`)
          ? { ...item, path: remap(item.path) }
          : item,
      ),
    )
    if (activeInside && previousActive) {
      const mapped = remap(previousActive)
      activeRef.current = mapped
      setActivePath(mapped)
    }
    // 展开状态里存的是文件夹路径，移动后键也要跟着换（undefined = 全展开，不用动）
    if (treeExpanded) {
      const nextExpanded = treeExpanded.map(remap)
      setTreeExpanded(nextExpanded)
      persistUi({ treeExpanded: nextExpanded })
    }
    const remappedCursor: Record<string, number> = {}
    for (const [key, value] of Object.entries(cursorByPathRef.current)) remappedCursor[remap(key)] = value
    cursorByPathRef.current = remappedCursor
    const remappedScroll: Record<string, number> = {}
    for (const [key, value] of Object.entries(scrollByPathRef.current)) remappedScroll[remap(key)] = value
    scrollByPathRef.current = remappedScroll
    const remappedOutline: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(outlineCollapsedRef.current)) {
      remappedOutline[remap(key)] = value
    }
    outlineCollapsedRef.current = remappedOutline
    setOutlineCollapsed(remappedOutline)
    persistUi({ outlineCollapsed: remappedOutline })
    setStatus(`移动到「${targetFolder || '根目录'}」…`)

    // 2) 后台真移
    movesInFlightRef.current += 1
    void (async () => {
      try {
        // 移之前先落盘：移动是「读字节→在目标目录写→删源」，没写的修改会跟着源文件一起没
        if (activeInside) await save()
        if (entry.kind === 'folder') {
          const moved = await invoke<{
            entry: Entry
            notes?: Array<{
              oldPath: string
              newPath: string
              links?: Array<{ old: string; new: string; workspace: string }>
            }>
          }>('move_folder', {
            root: rootRef.current,
            path: entry.path,
            targetFolder,
          })
          metaRef.current = remapMetaPaths(metaRef.current, entry.path, newPath)
          scheduleMetaFlush()
          // 图片索引：文件夹里每篇笔记的引用路径和链接一次改完
          void remapImageNotesBatch(
            rootRef.current,
            (moved?.notes ?? []).map((note) => ({
              oldPath: note.oldPath,
              newPath: note.newPath,
              links: (note.links ?? [])
                .filter((link) => link.old !== link.new)
                .map((link) => ({ workspace: link.workspace, newLink: link.new })),
            })),
          ).catch(() => undefined)
          // 当前打开的笔记在文件夹里：后端已按新路径改好图片链接，强制重新读一遍
          if (activeInside && previousActive) {
            const mapped = remap(previousActive)
            const activeName = mapped.split('/').pop() ?? mapped
            activeRef.current = previousActive
            await openNote({
              path: mapped,
              name: activeName,
              title: activeName.replace(/\.(md|markdown)$/i, ''),
              kind: 'note',
              id: null,
              created: 0,
              modified: 0,
            })
          }
          setStatus(`已移动到「${targetFolder || '根目录'}」`)
          return
        }
        const moved = await invoke<{
          entry: Entry
          links?: Array<{ old: string; new: string; workspace: string }>
        }>('move_entry', {
          root: rootRef.current,
          path: entry.path,
          targetFolder,
        })
        metaRef.current = remapMetaPaths(metaRef.current, entry.path, newPath)
        scheduleMetaFlush()
        // 图片索引：引用里的笔记路径换新，链接换成移动后的相对链接
        void remapImageNotePaths(
          rootRef.current,
          entry.path,
          newPath,
          (moved?.links ?? []).map((link) => ({ workspace: link.workspace, newLink: link.new })),
        ).catch(() => undefined)
        // 挪的是当前这篇：后端已经把文件里的图片相对链接改好了，重新读盘覆盖编辑器里的旧链接
        if (wasActive && moved?.entry) await openNote(moved.entry)
        setStatus(`已移动到「${targetFolder || '根目录'}」`)
      } catch (e) {
        // 回滚
        setEntriesNow(snapshot)
        if (activeInside && previousActive) {
          activeRef.current = previousActive
          setActivePath(previousActive)
        }
        showError(String(e))
        setStatus('移动失败')
      } finally {
        movesInFlightRef.current -= 1
        // 不再整棵目录重扫：列表已经在上面按新路径改过了（重扫一次要好几秒）
      }
    })()
  }

  /**
   * 首启欢迎页。当成一篇虚拟笔记塞进现有编辑器，表格/代码块/公式的渲染全部复用，
   * 不需要另写一套 Markdown 渲染。
   *
   * 三条不能破：不读盘（read_note）、不写盘（write_note）、不把路径写进
   * ui-state-mobile.json 或 localStorage——否则下次启动会去读一个不存在的文件。
   */
  const showWelcome = () => {
    if (!editor || welcomeRef.current) return
    welcomeRef.current = true
    setWelcomeMode(true)
    activeRef.current = WELCOME_MOBILE_PATH
    setActivePath(WELCOME_MOBILE_PATH)
    frontmatterRef.current = ''
    // 一律先进浏览态，别一进欢迎页就弹输入法
    setEditing(false)
    editor.commands.setContent(WELCOME_MOBILE_BODY, { contentType: 'markdown' })
    dirtyRef.current = false
    dirtySinceRef.current = 0
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = 0
    }
    window.scrollTo(0, 0)
  }

  // 编辑器就绪后再塞欢迎页（首次启动时 editor 可能还没建好）
  useEffect(() => {
    if (!editor || !pendingWelcome) return
    setPendingWelcome(false)
    showWelcome()
  }, [editor, pendingWelcome])

  // ---- 提醒 / 确认弹窗（统一用 NoticeDialog）----
  const closeDialog = () => setDialog(null)
  /** 形态 1：仅提醒，过一会儿自动消失（也可以点遮罩或按安卓返回键关掉）。
   *  自动消失时间看文件顶部的 INFO_DISMISS_MS（当前 2000 毫秒 = 2 秒）。 */
  const showInfo = (text: string, autoDismissMs = INFO_DISMISS_MS) =>
    setDialog({ kind: 'info', text, autoDismissMs })
  /** 形态 2：必须点确认才消失（点遮罩、按返回键都不算）。 */
  const showConfirm = (
    text: string,
    options: { title?: string; confirmLabel?: string; onConfirm?: () => void } = {},
  ) => setDialog({ kind: 'confirm', text, ...options })
  /** 出错：必须确认。 */
  const showError = (text: string) => showConfirm(text, { title: '出错了' })

  /** 打开文件树里的条目：不支持的格式只提示，不读盘。 */
  const openEntry = (entry: Entry) => {
    if (entry.kind === 'file') {
      showInfo(`不支持的文件格式。`)
      return
    }
    void openNote(entry)
  }

  /**
   * 跳到正文第一处匹配并高亮（全局搜索点进来时用）。
   *
   * 只读浏览态：**不 focus、不进编辑态**（搜索是「看内容」的操作，进了编辑态会弹输入法、
   * 顶出工具栏，能看到的内容就剩一小条——用户反馈）。选区设进编辑器状态、当前匹配用
   * .search-hit-current 高亮标出；想看光标/编辑点一下正文即可（和普通打开一致）。
   */
  const jumpToSearchMatch = (keyword: string) => {
    if (!editor) return false
    const hits = findInDocument(editor, keyword)
    if (hits.length === 0) return false
    editor.commands.setSearchHighlights(hits, 0)
    selectFindMatch(editor, hits[0])
    return true
  }

  const openNote = async (
    entry: Entry,
    options?: { silent?: boolean; restore?: boolean; searchQuery?: string },
  ) => {
    if (!editor) return
    // 欢迎页不在笔记区里，没有可读的文件
    if (isWelcomePath(entry.path)) return
    // 从抽屉/整屏列表的搜索框点进来时，输入框还聚焦着、键盘还开着：打开笔记前先把键盘收掉，
    // 不然笔记全屏显示时下面还压着一个键盘（用户反馈「能看到的是少部分屏幕」）
    const activeElement = document.activeElement
    if (
      activeElement instanceof HTMLElement &&
      (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA')
    ) {
      activeElement.blur()
    }
    if (entry.path === activeRef.current) {
      // 已经开着这篇了：从搜索点进来就跳到匹配处，别的什么都不动
      if (options?.searchQuery) jumpToSearchMatch(options.searchQuery)
      return
    }
    setBusy(true)
    // 先把上一篇写完再切：否则 700ms 防抖窗口里的修改会被下面的 setContent 直接冲掉
    await save()
    // 顺手记下上一篇的光标和滚动位置
    const previous = activeRef.current
    if (previous) {
      cursorByPathRef.current[previous] = editor.state.selection.from
      scrollByPathRef.current[previous] = Math.round(window.scrollY)
    }
    try {
      const readStartedAt = performance.now()
      const raw = await invoke<string>('read_note', {
        root: rootRef.current,
        path: entry.path,
      })
      if (options?.restore) bootTimings['readNoteMs'] = Math.round(performance.now() - readStartedAt)
      const { head, body } = splitRawFrontmatter(raw)
      frontmatterRef.current = head
      // 旧记录没有内容指纹时补一次，补指纹不改 modified；后续保存才能按 hash 判断。
      const metaEntry = metaRef.current.notes.find((note) => note.path === entry.path)
      if (metaEntry && !metaEntry.contentHash) {
        try {
          const rawHash = await hashNoteText(raw)
          metaRef.current = updateMetaNoteContent(
            metaRef.current,
            entry.path,
            rawHash,
            beijingInstant(Date.now()),
          )
          scheduleMetaFlush()
        } catch {
          // 哈希失败不影响打开；下一次保存会再补
        }
      }
      activeRef.current = entry.path
      setActivePath(entry.path)
      // 打开笔记一律先进浏览态，不抢焦点、不弹输入法
      setEditing(false)
      // 先记一下：setContent 可能触发一次 onUpdate，不能让它当成「用户改过」，
      // 否则每打开一篇就白写一次盘（还会把修改时间顶新，打乱按修改时间排序）
      const restoreCursor = cursorByPathRef.current[entry.path]
      editor.commands.setContent(body, { contentType: 'markdown' })
      if (options?.restore) markBoot('contentSet')
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = 0
      }
      dirtySinceRef.current = 0
      dirtyRef.current = false
      // 恢复光标：setContent 会把上一篇的选区映射过来，位置可能越界，这里夹一下
      const maxPos = editor.state.doc.content.size
      editor.commands.setTextSelection(
        restoreCursor ? Math.min(Math.max(1, restoreCursor), maxPos) : 1,
      )
      const restoreSavedScroll = () => {
        // 恢复滚动：等两帧让内容（图片、表格）布局完再滚，否则位置会被拉回
        const savedScroll = scrollByPathRef.current[entry.path]
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (activeRef.current !== entry.path) return
            window.scrollTo(0, savedScroll ?? 0)
          })
        })
      }
      // 从全局搜索点进来：跳到第一处匹配并高亮（浏览态，不聚焦、不弹键盘）；
      // 正文里没找到匹配（比如命中来自渲染后的表格/公式文字）就退回原来的滚动记忆
      if (options?.searchQuery) {
        if (!jumpToSearchMatch(options.searchQuery)) restoreSavedScroll()
      } else {
        restoreSavedScroll()
      }
      persistUi({ activePath: entry.path })
      window.localStorage.setItem(LAST_NOTE_KEY, entry.path)
      setStatus(`已打开 ${entry.title}`)
    } catch (e) {
      if (options?.silent) {
        // 启动恢复失败属于正常情况（笔记在别的设备上被删了/改名了），
        // 不该甩一条红条，清掉记忆、停在文件目录就好
        window.localStorage.removeItem(LAST_NOTE_KEY)
        persistUi({ activePath: '' })
        setStatus('上次打开的笔记已不存在')
      } else {
        showError(String(e))
        setStatus('打开笔记失败')
      }
    } finally {
      setBusy(false)
    }
  }

  /**
   * 全量扫描。220 篇笔记在 R17 上要 4 秒——它和读笔记走同一个 ContentResolver，
   * 并行跑会把读笔记堵在后面，所以首屏（笔记显示出来）之后才启动它。
   */
  const scanStartedRef = useRef(false)
  const startScan = () => {
    if (scanStartedRef.current) return
    const root = rootRef.current
    if (!root) return
    scanStartedRef.current = true
    markBoot('scanStart')
    const startedAt = performance.now()
    void invoke<NotebookData>('scan_notebook', { root })
      .then(async (data) => {
        markBoot('scanDone')
        const cost = Math.round(performance.now() - startedAt)
        const meta = await loadNotebookMeta(root)
        markBoot('metaLoaded')
        // 外部移动要用「adopt 之前的 meta」判断：adopt 会把新路径写进 meta，判断就不准了
        let moves: ReturnType<typeof computeStablePathMoves> | null = null
        try {
          moves = computeStablePathMoves(meta, data as unknown as CoreNotebookData)
        } catch {
          moves = null
        }
        // 目录先给界面（树马上可用）——不要等移动修复/链接修复（那是后台的事）
        setNotebook({ ...data, entries: adoptMeta(data.entries, meta, root) })
        markBoot('entriesSet')
        if (moves) {
          try {
            await reconcileMoves(root, data, meta, moves)
            markBoot('reconciled')
          } catch {
            /* 外部对账失败不影响打开 */
          }
        }
        // 慢的「链接对不上」修复要读上百篇：再往后放，别和首屏/输入抢磁盘
        window.setTimeout(() => {
          void repairMismatches(root, data).catch(() => undefined)
        }, 2000)
        setStatus(
          `${data.name}：${data.entries.filter((e) => e.kind === 'note').length} 篇 · 扫描 ${cost}ms`,
        )
      })
      .catch(() => {
        rootRef.current = ''
        setStatus('上次的笔记区已失效，请重新选择')
        setBooting(false)
      })
  }

  /** 目录缓存：上次扫描合并后的 entries，启动时先把树摆出来（扫描结果回来会替换）。 */
  const restoreTreeFromCache = (root: string) => {
    try {
      const raw = window.localStorage.getItem(TREE_CACHE_KEY)
      if (!raw) return
      const cached = JSON.parse(raw) as { root?: string; name?: string; entries?: Entry[] }
      if (!cached || cached.root !== root || !Array.isArray(cached.entries)) return
      setNotebook({ root, name: cached.name ?? '', entries: cached.entries })
      markBoot('treeFromCache')
    } catch {
      /* 缓存坏了就当没有 */
    }
  }

  /**
   * 笔记显示出来之后，剩下的全放后台：
   * 先把缓存的目录摆上（抽屉马上能用）→ 读 ui-state（排序/展开/光标/滚动；单独读，别和扫描抢）→ 全量扫描。
   */
  const afterNoteShown = () => {
    const root = rootRef.current
    if (!root) return
    restoreTreeFromCache(root)
    if (uiLoadedRef.current) {
      startScan()
      return
    }
    uiLoadedRef.current = true
    void (async () => {
      const ui = await loadMobileUiState(root).catch(() => null)
      markBoot('uiLoaded')
      applyUiState(ui)
      // 启动时为了先显示笔记，光标/滚动是后到的：现在补上（用户已经在输入就不动）
      const current = activeRef.current
      if (current && editor && !dirtyRef.current && !welcomeRef.current) {
        const pos = cursorByPathRef.current[current]
        if (pos && pos > 1) {
          const maxPos = editor.state.doc.content.size
          editor.commands.setTextSelection(Math.min(Math.max(1, pos), maxPos))
        }
        const savedScroll = scrollByPathRef.current[current]
        if (savedScroll) {
          window.requestAnimationFrame(() => {
            if (activeRef.current === current) window.scrollTo(0, savedScroll)
          })
        }
      }
      // ui-state 里的 activePath 和刚恢复的那篇不一样（少见，比如 localStorage 过期了）：切过去
      const target = ui?.activePath
      if (target && target !== activeRef.current && !dirtyRef.current) {
        const name = target.split('/').pop() ?? target
        void openNote(
          {
            path: target,
            name,
            title: name.replace(/\.(md|markdown)$/i, ''),
            kind: 'note',
            id: null,
            created: 0,
            modified: 0,
          },
          { silent: true },
        )
      }
    })().finally(() => startScan())
  }

  // 换笔记 / 关闭笔记时把查找条收掉（组件卸载会顺手清高亮）
  useEffect(() => {
    setFindOpen(false)
  }, [activePath])

  // ---- 全文搜索（正文）----
  // 复用桌面端的 core/search.ts：renderedPlainText 把 Markdown 变成「渲染后文字」，
  // searchWorkspace 按标题 → 正文匹配。手机端没有桌面那份「打开笔记区后把正文全预热进内存」，
  // 所以正文按需后台读：一输入关键词就开读（并发 4、逐篇 yield），标题/路径命中立刻出来，
  // 正文命中随索引进度补上（UI first）。
  const invalidateSearchIndex = () => {
    searchTokenRef.current += 1
    searchIndexingRef.current = false
    searchTextRef.current.clear()
    searchLoadedRef.current.clear()
    setSearchVersion((version) => version + 1)
  }

  const forgetSearchNote = (path: string) => {
    if (!searchLoadedRef.current.has(path)) return
    searchLoadedRef.current.delete(path)
    searchTextRef.current.delete(path)
    setSearchVersion((version) => version + 1)
  }

  const startSearchIndex = (targets: Entry[]) => {
    const root = rootRef.current
    if (!root || targets.length === 0 || searchIndexingRef.current) return
    searchIndexingRef.current = true
    const runToken = searchTokenRef.current
    const queue = targets.slice()
    let cursor = 0
    let lastBump = 0
    const bump = () => {
      const now = performance.now()
      if (now - lastBump < 120) return
      lastBump = now
      setSearchVersion((version) => version + 1)
    }
    const worker = async () => {
      while (cursor < queue.length && searchTokenRef.current === runToken) {
        const entry = queue[cursor]
        cursor += 1
        if (searchLoadedRef.current.has(entry.path)) continue
        try {
          const raw = await invoke<string>('read_note', { root, path: entry.path })
          if (searchTokenRef.current !== runToken) return
          const body = splitRawFrontmatter(raw).body
          let text: string
          if (entry.path.toLowerCase().endsWith('.txt')) {
            text = body.replace(/\s+/g, ' ').trim()
          } else {
            try {
              text = renderedPlainText(body)
            } catch {
              // 单篇解析失败不能拖垮整个搜索
              text = body.replace(/[#*_`>$[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
            }
          }
          searchTextRef.current.set(entry.path, text)
          searchLoadedRef.current.add(entry.path)
        } catch {
          // 读不到也记一笔，别每次搜索都重试这一篇
          searchTextRef.current.set(entry.path, '')
          searchLoadedRef.current.add(entry.path)
        }
        bump()
        // marked/katex 解析是同步的：让出主线程，输入不卡
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }
    }
    void Promise.all(Array.from({ length: 4 }, () => worker())).then(() => {
      if (searchTokenRef.current !== runToken) return
      searchIndexingRef.current = false
      setSearchVersion((version) => version + 1)
    })
  }

  const searchKeyword = useDeferredValue(query.trim())
  const searchableNotes = useMemo(
    () =>
      (notebook?.entries ?? []).filter(
        (entry) => entry.kind === 'note' && isSearchablePath(entry.path),
      ),
    [notebook],
  )
  const searchProgress = useMemo(() => {
    let done = 0
    for (const entry of searchableNotes) {
      if (searchLoadedRef.current.has(entry.path)) done += 1
    }
    return { done, total: searchableNotes.length }
  }, [searchableNotes, searchVersion])
  const searchRows = useMemo(() => {
    const keyword = searchKeyword.toLowerCase()
    if (!keyword) return []
    const entries = notebook?.entries ?? []
    const rows: MobileSearchRow[] = []
    const matched = new Set<string>()
    for (const entry of entries) {
      if (entry.kind !== 'note' || !isSearchablePath(entry.path)) continue
      if (
        entry.title.toLowerCase().includes(keyword) ||
        entry.path.toLowerCase().includes(keyword)
      ) {
        matched.add(entry.path)
        rows.push({
          path: entry.path,
          title: entry.title,
          badge: '标题',
          snippet: entry.path,
          match: 'title',
        })
      }
    }
    const rest = entries.filter(
      (entry) =>
        entry.kind === 'note' && isSearchablePath(entry.path) && !matched.has(entry.path),
    )
    if (rest.length > 0) {
      const items = rest.map((entry) => ({
        path: entry.path,
        title: entry.title,
        kind: entry.kind,
      })) as unknown as WorkspaceItem[]
      const hits = searchWorkspace(items, () => '', searchKeyword, 40, (path) =>
        searchTextRef.current.get(path) ?? '',
      )
      for (const hit of hits) {
        if (hit.match !== 'content') continue
        rows.push({
          path: hit.path,
          title: hit.title,
          badge: '正文',
          snippet: hit.snippet,
          match: 'content',
        })
      }
    }
    return rows
  }, [searchKeyword, notebook, searchVersion])

  // 一搜正文就开始后台读索引（标题命中不用等它）
  useEffect(() => {
    if (!searchKeyword) return
    if (searchIndexingRef.current) return
    const missing = searchableNotes.filter((entry) => !searchLoadedRef.current.has(entry.path))
    if (missing.length === 0) return
    startSearchIndex(missing)
  }, [searchKeyword, searchableNotes, searchVersion])

  // 列表变了（移动/重命名/删除/扫描结果）：把已不存在的路径从正文索引里去掉；
  // 内容变了的（保存）在 save() 里单独 forget
  useEffect(() => {
    if (!notebook) return
    const known = new Set(notebook.entries.map((entry) => entry.path))
    let dropped = false
    for (const path of Array.from(searchLoadedRef.current)) {
      if (!known.has(path)) {
        searchLoadedRef.current.delete(path)
        searchTextRef.current.delete(path)
        dropped = true
      }
    }
    if (dropped) setSearchVersion((version) => version + 1)
  }, [notebook])

  const openSearchResult = (row: MobileSearchRow) => {
    closeDrawer()
    const entry = (notebookRef.current?.entries ?? []).find((item) => item.path === row.path)
    if (!entry) return
    void openNote(entry, { searchQuery: row.match === 'content' ? searchKeyword : undefined })
  }

  // 启动恢复：编辑器一就绪就打开上次那篇（不等全量扫描），恢复完再放行首屏
  useEffect(() => {
    if (!editor || !pendingRestore) return
    markBoot('restoreEffect')
    const path = pendingRestore
    setPendingRestore(null)
    if (activeRef.current === path) {
      setBooting(false)
      afterNoteShown()
      return
    }
    const name = path.split('/').pop() ?? path
    const entry: Entry = {
      path,
      name,
      title: name.replace(/\.(md|markdown)$/i, ''),
      kind: 'note',
      id: null,
      created: 0,
      modified: 0,
    }
    void openNote(entry, { silent: true, restore: true }).finally(() => {
      markBoot('noteShown')
      setBooting(false)
      // 笔记已经显示出来了，其余加载全放后台（目录缓存 + 扫描 + ui-state）
      afterNoteShown()
    })
  }, [editor, pendingRestore])

  /**
   * 大纲点标题：只滚动，不动光标、不聚焦——按用户的要求，浏览时点大纲
   * 就像用手指滑了一下页面，不该把输入法顶出来。想编辑再点一下正文。
   *
   * 用瞬时滚动而不是 behavior:'smooth'：长文档里平滑滚动要好几秒，而且紧接着
   * 关抽屉的重渲染会把它打断，等于没跳。
   */
  const jumpToHeading = (pos: number) => {
    if (!editor) return
    const dom = editor.view.domAtPos(pos + 1).node
    const element =
      dom.nodeType === Node.ELEMENT_NODE ? (dom as HTMLElement) : dom.parentElement
    if (element) {
      // 别用 scrollIntoView({ block: 'start' })：它会把标题顶到视口最上面，
      // 正好被 sticky 顶栏盖住，看起来「跳高了一点」。这里按顶栏实际高度留出
      // 余量，再往下让一点点。
      const barHeight = topBarRef.current?.offsetHeight ?? 60
      const top = element.getBoundingClientRect().top + window.scrollY
      window.scrollTo({ top: Math.max(0, top - barHeight - 12) })
    }
    closeDrawer()
  }

  /** 删除：弹「确认 + 取消」对话框（返回键 = 取消）。先收起抽屉，免得盖住弹窗。 */
  const requestDelete = (entry: Entry) => {
    closeDrawer()
    setDialog({
      kind: 'confirm-cancel',
      text: `删除「${entry.name}」？`,
      confirmLabel: '删除',
      cancelLabel: '取消',
      danger: true,
      onConfirm: () => {
        void deleteEntry(entry)
      },
    })
  }

  // 启动时恢复上次的笔记区；权限被系统收回时静默降级为「重新选」
  useEffect(() => {
    markBoot('bootEffect')
    void (async () => {
      const value = await invoke<string | null>('load_notebook_root')
      markBoot('rootLoaded')
      if (!value) {
        // 全新安装 / 清过数据：先给一页手机版欢迎说明，同时引导去打开笔记区
        setPendingWelcome(true)
        setBooting(false)
        return
      }
      rootRef.current = value
      // 先恢复上一篇：立刻读盘，不等 ui-state、不等目录扫描（其余都等笔记显示出来再做）
      const cached = window.localStorage.getItem(LAST_NOTE_KEY)
      if (cached) {
        setPendingRestore(cached)
        return
      }
      // localStorage 没记忆（清过数据 / 老版本）：只能先读 ui-state 里的 activePath 兜底
      const ui = await loadMobileUiState(value).catch(() => null)
      uiLoadedRef.current = true
      markBoot('uiLoaded')
      applyUiState(ui)
      const target = ui?.activePath
      if (target) {
        setPendingRestore(target)
        return
      }
      // 没有要恢复的笔记：直接进列表，扫描现在就开
      setBooting(false)
      restoreTreeFromCache(value)
      startScan()
    })()
  }, [])

  useEffect(() => {
    // 调试版才显示底部状态条；release 包里这个命令返回 false
    void invoke<boolean>('is_debug_build')
      .then(setDebugBuild)
      .catch(() => setDebugBuild(false))
  }, [])

  useEffect(() => {
    // 关抽屉会 history.back()。浏览器默认（scrollRestoration = 'auto'）会在
    // 历史回退时恢复当时的滚动位置，于是大纲跳转刚滚过去就被拉回原处。
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
  }, [])

  // notebook 的 ref 镜像：乐观更新失败回滚时要用「改之前」的快照
  useEffect(() => {
    notebookRef.current = notebook
  }, [notebook])

  useEffect(() => {
    bootingRef.current = booting
  }, [booting])

  // 目录缓存落盘（防抖）：只要列表变了就更新，下次启动能立刻把树摆出来
  useEffect(() => {
    if (!notebook) return
    const snapshot = notebook
    const root = rootRef.current || snapshot.root
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          TREE_CACHE_KEY,
          JSON.stringify({ root, name: snapshot.name, entries: snapshot.entries }),
        )
      } catch {
        /* 存不下就算了 */
      }
    }, 800)
    return () => window.clearTimeout(timer)
  }, [notebook])

  // 滚动位置：手机上滚动的是整个文档，不是内部容器
  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const path = activeRef.current
        if (!path) return
        const top = Math.round(window.scrollY)
        if (scrollByPathRef.current[path] === top) return
        scrollByPathRef.current[path] = top
        uiDirtyRef.current = true
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  // 光标/滚动这类高频率状态 2 秒合并写一次，别每动一下就写盘
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!uiDirtyRef.current) return
      uiDirtyRef.current = false
      persistUi({
        activePath: activeRef.current ?? '',
        cursor: cursorByPathRef.current,
        scroll: scrollByPathRef.current,
      })
    }, 2000)
    return () => window.clearInterval(timer)
  }, [])

  // 心跳：连续打字时 700ms 防抖会被一直重置，5 秒兜底写一次。
  // 也顺带覆盖「WebView 被系统冻结、定时器没机会跑」之前的最后一段编辑。
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!dirtyRef.current) return
      if (!dirtySinceRef.current) return
      if (Date.now() - dirtySinceRef.current < 5000) return
      void save()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    // 切后台 / 页面隐藏 / 关闭前补一次：安卓上 WebView 可能马上被冻结
    const flush = () => {
      void save()
      flushUiState()
      void flushMeta()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flush()
        return
      }
      // 回到前台重扫一次：文件管理器 / 同步工具在后台改了路径也能发现
      // （还没恢复完笔记时不重扫：会和读笔记/启动扫描抢 ContentResolver）
      if (rootRef.current && !welcomeRef.current && !bootingRef.current) {
        bootTimings['visibilityRefreshes'] = (bootTimings['visibilityRefreshes'] ?? 0) + 1
        markBoot('visibilityRefresh')
        void refresh()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      // 退出前把还没落盘的内容、界面记忆和 meta 各补写一次
      void save()
      flushUiState()
      void flushMeta()
    }
  }, [])

  // 输入法弹起后自己还会再滚一次（它只把光标送到「键盘上方」，不知道我们底部压着工具栏），
  // 那一下会把我们刚做的修正顶回去。所以在进入编辑态/视口变化后的短时间内多点几次，
  // keepCaretVisible 是幂等的：光标已经露着就什么都不做。
  const caretCheckTimers = useRef<number[]>([])
  const scheduleCaretChecks = () => {
    for (const timer of caretCheckTimers.current) window.clearTimeout(timer)
    caretCheckTimers.current = [0, 60, 160, 320, 640, 1000].map((delay) =>
      window.setTimeout(() => keepCaretVisible(), delay),
    )
  }
  useEffect(() => {
    return () => {
      for (const timer of caretCheckTimers.current) window.clearTimeout(timer)
      caretCheckTimers.current = []
    }
  }, [])

  // 键盘是异步弹起的：视口高度变了以后再按新高度重算一次锚点，
  // 否则用的是键盘弹出前的高度，光标会被顶到键盘下面。
  useEffect(() => {
    if (!editing || !editor) return
    const viewport = window.visualViewport
    let frame = 0
    let timer = 0
    const reanchor = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        scheduleCaretChecks()
      })
    }
    viewport?.addEventListener('resize', reanchor)
    // 少数机型不派发 visualViewport.resize，补一次
    timer = window.setTimeout(reanchor, 350)
    return () => {
      viewport?.removeEventListener('resize', reanchor)
      if (frame) window.cancelAnimationFrame(frame)
      if (timer) window.clearTimeout(timer)
    }
  }, [editing, editor])

  // 编辑中光标移动/打字：只在越过安全线时滚动最小距离，别每按一个字都跳
  useEffect(() => {
    if (!editing || !editor) return
    let frame = 0
    const nudge = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        keepCaretVisible()
      })
    }
    editor.on('selectionUpdate', nudge)
    return () => {
      editor.off('selectionUpdate', nudge)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [editing, editor])

  // 浏览态默认不可编辑：不会弹输入法、拖拽只算手势。点一下编辑区才进编辑。
  useEffect(() => {
    if (!editor) return
    editor.setEditable(editing)
    if (!editing) editor.commands.blur()
  }, [editor, editing])

  /**
   * 浏览态下，编辑区里**任意位置**横向滑动也能开抽屉：
   * 从左往右 → 文件目录，从右往左 → 大纲。
   *
   * 只对浏览态生效：编辑态里横向拖动是选字，不能被抢走。
   * 起点在屏幕边缘时不处理，交给 SwipeDrawer 的跟手拖拽；
   * 起点在表格里：先让表格自己横滚，滚到边了、手指还在同方向继续滑，
   * 再转成抽屉手势（用户报的「表格拉到底继续滑打不开抽屉」就是这里）。
   */
  useEffect(() => {
    if (editing) return
    const element = editorWrapRef.current
    if (!element) return
    const gesture = bodySwipeRef.current
    const EDGE_GUARD = 30
    const THRESHOLD = 60

    /** 表格还能不能沿 dx 的方向继续横滚（dx>0 = 手指往右，scrollLeft 变小）。 */
    const canScrollTable = (table: HTMLElement, dx: number) => {
      const max = table.scrollWidth - table.clientWidth
      if (max <= 1) return false
      return dx > 0 ? table.scrollLeft > 1 : table.scrollLeft < max - 1
    }

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return
      const touch = event.touches[0]
      const target = event.target as HTMLElement | null
      const table =
        target && typeof target.closest === 'function'
          ? (target.closest('.tableWrapper') as HTMLElement | null)
          : null
      if (touch.clientX <= EDGE_GUARD || touch.clientX >= window.innerWidth - EDGE_GUARD) {
        return
      }
      gesture.active = true
      gesture.axis = ''
      gesture.startX = touch.clientX
      gesture.startY = touch.clientY
      gesture.lastX = touch.clientX
      gesture.table = table
      gesture.edgeX = 0
    }

    const onMove = (event: TouchEvent) => {
      if (!gesture.active) return
      const touch = event.touches[0]
      if (!touch) return
      const dx = touch.clientX - gesture.startX
      const dy = touch.clientY - gesture.startY
      gesture.lastX = touch.clientX
      if (!gesture.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
          gesture.active = false
          return
        }
        // 起点在表格里：先让表格自己横滚（不拦默认行为）
        if (gesture.table && canScrollTable(gesture.table, dx)) {
          gesture.axis = 'table'
          return
        }
        gesture.axis = 'x'
      }
      if (gesture.axis === 'table') {
        // 表格滚到边了、手指还在同方向继续滑 → 转成抽屉手势
        if (gesture.table && canScrollTable(gesture.table, dx)) return
        gesture.axis = 'x'
        // 从这一刻起继续滑的距离才算抽屉手势的位移，避免「刚好把表格滚到底」就误开抽屉
        if (!gesture.edgeX) gesture.edgeX = touch.clientX
      }
      // 判定成横向后要拦住默认行为，否则页面会跟着横滚
      if (event.cancelable) event.preventDefault()
    }

    const onEnd = () => {
      if (!gesture.active || gesture.axis !== 'x') {
        gesture.active = false
        gesture.axis = ''
        gesture.table = null
        gesture.edgeX = 0
        return
      }
      const total = gesture.lastX - (gesture.edgeX || gesture.startX)
      gesture.active = false
      gesture.axis = ''
      gesture.table = null
      gesture.edgeX = 0
      if (Math.abs(total) < THRESHOLD) return
      if (total > 0) {
        setEditing(false)
        openDrawer('files')
      } else {
        setEditing(false)
        openDrawer('outline')
      }
    }

    element.addEventListener('touchstart', onStart, { passive: true })
    element.addEventListener('touchmove', onMove, { passive: false })
    element.addEventListener('touchend', onEnd)
    element.addEventListener('touchcancel', onEnd)
    return () => {
      element.removeEventListener('touchstart', onStart)
      element.removeEventListener('touchmove', onMove)
      element.removeEventListener('touchend', onEnd)
      element.removeEventListener('touchcancel', onEnd)
    }
  }, [editing, activePath])

  /** 插入图片：SAF 选图 → Rust 存进 .img/<年>/ → 编辑器插入相对路径。 */
  const insertImage = async () => {
    if (!editor || !activeRef.current) return
    try {
      const saved = await pickNotebookImageAndroid(rootRef.current, activeRef.current)
      if (!saved) {
        setStatus('已取消插入图片')
        return
      }
      // 选图期间可能切了笔记，路径就不对了
      if (!activeRef.current) return
      const notePath = activeRef.current
      const root = rootRef.current
      // 和桌面端一样把新图登记进 .mdynote/sync/images.json（全端共用的图片索引）
      void registerImage(
        root,
        notePath,
        saved.workspacePath,
        saved.filename,
        saved.id,
        saved.path,
      ).catch(() => undefined)
      editor
        .chain()
        .focus()
        .insertContent({ type: 'image', attrs: { src: saved.path, alt: '' } })
        .run()
      setStatus(`已插入 ${saved.filename}`)
    } catch (error) {
      showError(String(error))
      setStatus('插入图片失败')
    }
  }

  /** 工具栏命令的统一入口：没在编辑态就先切过去，下一帧再执行。 */
  const runEditorCommand = (run: (target: NonNullable<typeof editor>) => void) => {
    if (!editor) return
    if (!editing) {
      setEditing(true)
      window.requestAnimationFrame(() => {
        if (!editor.isDestroyed) run(editor)
      })
      return
    }
    run(editor)
  }

  /** 点编辑区：进编辑态，并把光标放到点到的位置。 */
  /**
   * 光标被键盘/工具栏挡住时，滚最小的距离让它刚好露在上面。
   *
   * 手机上键盘弹起后窗口会缩（Android 10 走 adjustResize，实测 innerHeight 704 → 429），
   * 所以不改布局，只补滚动。原则是**尽量不动**：光标本来就在可视区里就不滚。
   */
  const keepCaretVisible = () => {
    if (!editor || editor.isDestroyed) return
    let caret: { top: number; bottom: number }
    try {
      caret = editor.view.coordsAtPos(editor.state.selection.from)
    } catch {
      return
    }
    const toolbar = document.querySelector('.mobile-editor-toolbar') as HTMLElement | null
    const toolbarHeight = toolbar ? toolbar.offsetHeight : 0
    const topBarHeight = topBarRef.current?.offsetHeight ?? 56
    const topLimit = topBarHeight + 12
    const bottomLimit = window.innerHeight - toolbarHeight - 12
    if (bottomLimit <= topLimit) return
    if (caret.bottom > bottomLimit) {
      window.scrollBy(0, caret.bottom - bottomLimit + 8)
    } else if (caret.top < topLimit) {
      window.scrollBy(0, caret.top - topLimit - 8)
    }
  }

  const enterEditing = (event: React.MouseEvent<HTMLDivElement>) => {
    if (editing || !editor) return
    // 代码块头部的语言选择、复制按钮这些节点视图里的控件：点它们不是「要编辑正文」，
    // 顺手聚焦编辑器会把输入法顶出来（复制按钮闪一下键盘就是这么来的）。
    if ((event.target as HTMLElement).closest('button, select, input, textarea, a')) return
    const coords = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    setEditing(true)
    // setEditable 要下一帧才生效，聚焦放到 rAF 里
    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      if (coords?.pos != null) {
        editor.chain().focus().setTextSelection(coords.pos).run()
      } else {
        editor.commands.focus()
      }
      scheduleCaretChecks()
    })
  }

  // 大纲数据：跟着编辑器事务更新，一帧内多次改动合并成一次
  useEffect(() => {
    if (!editor) return
    let frame = 0
    const update = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (editor.isDestroyed) return
        const snapshot = readEditorState(editor)
        setHeadings(snapshot.headings)
        setActivePos(snapshot.activeHeading?.pos ?? null)
        // 光标位置按笔记存一份，切回来能回到原处
        const path = activeRef.current
        if (path && editor.state.selection.from !== cursorByPathRef.current[path]) {
          cursorByPathRef.current[path] = editor.state.selection.from
          uiDirtyRef.current = true
        }
      })
    }
    update()
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [editor])

  // 首屏闸门：恢复上次那篇之前只放一张空白纸，不要先闪「打开笔记区」再闪「文件目录」
  if (booting) {
    return (
      <div
        style={{ ...S.page, background: '#f5f3ee', justifyContent: 'center', alignItems: 'center' }}
        aria-busy="true"
      >
        <div style={{ fontSize: 13, color: '#a39a8b' }}>正在打开上次的笔记…</div>
      </div>
    )
  }

  return (
    <div style={S.page}>
      <div
        ref={topBarRef}
        style={{ ...S.topBar, flexDirection: 'column', alignItems: 'stretch' }}
        className="mobile-topbar"
      >
        <div
          className="mobile-topbar-row"
          style={{ display: 'flex', alignItems: 'center', width: '100%' }}
          onClick={(event) => {
            const target = event.target as HTMLElement | null
            if (!target || typeof target.closest !== 'function') return
            // 点标题栏的空白处（没点在按钮上）→ 退出编辑态 / 收起键盘
            if (target.closest('button, input, select, textarea, a')) return
            if (editing) setEditing(false)
          }}
        >
        {activePath && !welcomeMode ? (
          <button
            style={S.iconBtn}
            onClick={() => {
              setEditing(false)
              openDrawer('files')
            }}
            aria-label="打开文件目录"
          >
            <MenuOutlined />
          </button>
        ) : null}
        <div
          style={{
            fontWeight: 700,
            fontSize: 15,
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {welcomeMode
            ? 'mdynote'
            : activePath
            ? (notebook?.entries.find((entry) => entry.path === activePath)?.title ??
              // 启动恢复时扫描还在跑，先用路径推标题，避免顶栏闪一下「编辑中」
              (activePath.split('/').pop() ?? activePath).replace(/\.(md|markdown)$/i, ''))
            : notebook?.name ?? 'mdynote'}
        </div>
        {/* 笔记内查找：在大纲左边 */}
        {activePath && !welcomeMode ? (
          <button
            style={S.btnGhost}
            onClick={() => setFindOpen((open) => !open)}
            aria-label="查找"
          >
            <SearchOutlined />
          </button>
        ) : null}
        {/* 手势也能拉出抽屉，但手势不可见，留一个按钮做发现入口 */}
        {activePath && !welcomeMode ? (
          <button
            style={S.btnGhost}
            onClick={() => {
              setEditing(false)
              openDrawer('outline')
            }}
            aria-label="大纲"
          >
            <ProfileOutlined />
          </button>
        ) : null}
        {notebook && !activePath ? (
          <button
            style={S.btnGhost}
            disabled={busy}
            onClick={() => {
              setCreating(!creating)
              setCreateParent('')
              setCreateKind('note')
              setNewName('')
            }}
          >
            新建
          </button>
        ) : null}
        {!activePath || welcomeMode ? (
          <button style={S.btn} disabled={busy} onClick={openNotebook}>
            {notebook ? '换区' : '打开笔记区'}
          </button>
        ) : null}
      
        </div>
        {activePath && !welcomeMode && findOpen && editor ? (
          <MobileFindBar
            editor={editor}
            onClose={() => setFindOpen(false)}
            onNotice={showInfo}
          />
        ) : null}
      </div>

      {creating && !activePath && !drawerOpen ? (
        <div style={{ ...S.row, flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div style={{ display: 'flex' }}>
            <button
              style={{
                ...(createKind === 'note' ? S.btn : S.btnGhost),
                minHeight: 34,
                padding: '6px 10px',
                fontSize: 12,
              }}
              onClick={() => setCreateKind('note')}
            >
              新建笔记
            </button>
            <button
              style={{
                ...(createKind === 'folder' ? S.btn : S.btnGhost),
                minHeight: 34,
                padding: '6px 10px',
                fontSize: 12,
                marginLeft: 6,
              }}
              onClick={() => setCreateKind('folder')}
            >
              新建文件夹
            </button>
          </div>
          <input
            autoFocus
            value={newName}
            placeholder={
              createKind === 'folder' ? '新文件夹名字' : '新笔记名字（自动补 .md）'
            }
            onChange={(e) => setNewName(e.target.value)}
            style={S.input}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={S.btn} disabled={busy} onClick={() => void createEntry()}>
              确定
            </button>
            <button
              style={S.btnGhost}
              onClick={() => {
                setCreating(false)
                setNewName('')
                setCreateKind('note')
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {notebook && !activePath && !creating ? (
        <div style={{ ...S.row, paddingTop: 10, paddingBottom: 10, display: 'flex', gap: 8 }}>
          <input
            value={query}
            placeholder="搜索标题、路径或正文"
            onChange={(e) => setQuery(e.target.value)}
            style={{ ...S.input, flex: 1 }}
          />
          {query.trim() ? null : <SortTrigger sort={sort} onOpen={() => setSortSheetOpen(true)} />}
        </div>
      ) : null}

      {activePath ? (
        <>
          <div
            ref={editorWrapRef}
            style={S.editorWrap}
            className="mobile-editor"
            onClick={enterEditing}
          >
            <EditorContent editor={editor} />
          </div>
          {editing ? (
            <EditorToolbar
              editor={editor!}
              onCommand={runEditorCommand}
              onInsertImage={() => void insertImage()}
              onDismissEditing={() => setEditing(false)}
            />
          ) : null}
          <SwipeDrawer
            side="left"
            open={leftOpen}
            blocked={drawer === 'outline'}
            onOpen={() => {
              setEditing(false)
              openDrawer('files')
            }}
            onClose={closeDrawer}
            title="文件目录"
            headerExtra={
              <button
                style={{ ...S.btn, minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                disabled={busy}
                onClick={() => void openNotebook()}
              >
                换区
              </button>
            }
            toolbar={
              // 搜索独占一行，排序在第二行——360dp 的老机型上三样挤一行会把搜索框压扁
              <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
                <input
                  value={query}
                  placeholder="搜索标题、路径或正文"
                  onChange={(event) => setQuery(event.target.value)}
                  // 输入框有天然的 min-width，不给 0 会把同一行的按钮挤出面板
                  style={{ ...S.input, minWidth: 0, marginBottom: 8 }}
                />
                <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                  {query.trim() ? null : (
                    <SortTrigger sort={sort} onOpen={() => setSortSheetOpen(true)} />
                  )}
                  <button
                    style={{
                      ...S.btn,
                      marginLeft: 'auto',
                      minHeight: 36,
                      padding: '6px 12px',
                      fontSize: 13,
                    }}
                    disabled={busy}
                    onClick={() => startCreateIn('', 'note')}
                  >
                    新建
                  </button>
                </div>
                {creating ? (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ display: 'flex', marginBottom: 6 }}>
                      <button
                        style={{
                          ...(createKind === 'note' ? S.btn : S.btnGhost),
                          minHeight: 34,
                          padding: '6px 10px',
                          fontSize: 12,
                        }}
                        onClick={() => setCreateKind('note')}
                      >
                        新建笔记
                      </button>
                      <button
                        style={{
                          ...(createKind === 'folder' ? S.btn : S.btnGhost),
                          minHeight: 34,
                          padding: '6px 10px',
                          fontSize: 12,
                          marginLeft: 6,
                        }}
                        onClick={() => setCreateKind('folder')}
                      >
                        新建文件夹
                      </button>
                    </div>
                    <div style={{ ...S.sub, marginBottom: 4 }}>
                      {createKind === 'folder' ? '新建文件夹到' : '新建笔记到'}「
                      {createParent || '根目录'}」
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <input
                        autoFocus
                        value={newName}
                        placeholder={
                          createKind === 'folder' ? '文件夹名字' : '笔记名字（自动补 .md）'
                        }
                        onChange={(event) => setNewName(event.target.value)}
                        style={{ ...S.input, minWidth: 0, flex: 1 }}
                      />
                      <button
                        style={{ ...S.btn, marginLeft: 8, whiteSpace: 'nowrap' }}
                        disabled={busy}
                        onClick={() => void createEntry()}
                      >
                        确定
                      </button>
                      <button
                        style={{ ...S.btnGhost, marginLeft: 8, whiteSpace: 'nowrap' }}
                        onClick={() => {
                          setCreating(false)
                          setNewName('')
                          setCreateParent('')
                          setCreateKind('note')
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            }
          >
            {notebook ? (
              query.trim() ? (
                <MobileSearchResults
                  rows={searchRows}
                  progress={searchProgress}
                  indexing={searchIndexingRef.current}
                  pending={searchKeyword !== query.trim()}
                  onOpen={openSearchResult}
                />
              ) : (
                <NoteTree
                  entries={notebook.entries}
                  query={query}
                  expanded={treeExpanded}
                  onExpandedChange={updateTreeExpanded}
                  sort={sort}
                  onOpen={(entry) => {
                    closeDrawer()
                    openEntry(entry)
                  }}
                  onRename={(entry, name) => {
                    void renameEntry(entry, name)
                  }}
                  onDelete={requestDelete}
                  onMove={(entry, targetFolder) => {
                    void moveEntry(entry, targetFolder)
                  }}
                  onCreateNote={(folderPath) => startCreateIn(folderPath, 'note')}
                  onCreateFolder={(folderPath) => startCreateIn(folderPath, 'folder')}
                />
              )
            ) : null}
          </SwipeDrawer>
          <SwipeDrawer
            side="right"
            open={rightOpen}
            blocked={drawer === 'files'}
            onOpen={() => {
              setEditing(false)
              openDrawer('outline')
            }}
            onClose={closeDrawer}
            title="大纲"
          >
            <MobileOutline
              headings={headings}
              activePos={activePos}
              collapsedKeys={outlineCollapsed[activePath]}
              onCollapsedChange={updateOutlineCollapsed}
              onSelect={jumpToHeading}
            />
          </SwipeDrawer>
        </>
      ) : !notebook ? (
        <div style={{ ...S.row, background: 'transparent' }}>
          <div style={S.title}>还没有打开笔记区</div>
          <div style={S.sub}>点右上角「打开笔记区」，选一个存 .md 的文件夹</div>
        </div>
      ) : notebook.entries.length === 0 ? (
        // 笔记区还在但一篇笔记都没有（文件被外面删了 / 挪走了），给一句说明，
        // 别只剩一片空白让人以为卡住了
        <div style={{ ...S.row, paddingTop: 18, paddingBottom: 18 }}>
          <div style={S.title}>这个笔记区里还没有笔记</div>
          <div style={S.sub}>点右上角「新建」建一篇，或者「换区」选另一个笔记区。</div>
        </div>
      ) : query.trim() ? (
        <MobileSearchResults
          rows={searchRows}
          progress={searchProgress}
          indexing={searchIndexingRef.current}
          pending={searchKeyword !== query.trim()}
          onOpen={openSearchResult}
        />
      ) : (
        <NoteTree
          entries={notebook.entries}
          query={query}
          expanded={treeExpanded}
          onExpandedChange={updateTreeExpanded}
          sort={sort}
          onOpen={(entry) => {
            openEntry(entry)
          }}
          onRename={(entry, name) => {
            void renameEntry(entry, name)
          }}
          onDelete={requestDelete}
          onMove={(entry, targetFolder) => {
            void moveEntry(entry, targetFolder)
          }}
          onCreateNote={(folderPath) => startCreateIn(folderPath, 'note')}
          onCreateFolder={(folderPath) => startCreateIn(folderPath, 'folder')}
        />
      )}

      {sortSheetOpen ? (
        <SortSheet
          sort={sort}
          onChange={updateSort}
          onClose={() => setSortSheetOpen(false)}
        />
      ) : null}

      {debugBuild && !editing ? <div style={S.status}>{status}</div> : null}

      <NoticeDialog
        spec={dialog}
        onConfirm={() => {
          const current = dialogRef.current
          if (!current) return
          setDialog(null)
          current.onConfirm?.()
        }}
        onCancel={() => {
          const current = dialogRef.current
          if (!current) return
          setDialog(null)
          current.onCancel?.()
        }}
        onDismiss={closeDialog}
      />
    </div>
  )
}
