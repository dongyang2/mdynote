import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Dropdown, Menu, Tree, message } from 'antd'
import {
  AimOutlined,
  AlignLeftOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  DownOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import type {
  TreeSortKey,
  TreeSortOrder,
  TreeNodeData,
  WorkspaceItem,
} from '../core/mockWorkspace'
import { placeContextMenu } from '../core/contextMenu'
import {
  ancestorFolders,
  autoExpandedToCollapse,
  renameDraftFromPath,
  resolveMoveDrop,
  type DropHover,
} from '../core/treeMove'

function collectFolderKeys(nodes: TreeNodeData[]): string[] {
  const keys: string[] = []
  const visit = (level: TreeNodeData[]) => {
    for (const node of level) {
      if (node.kind === 'folder') {
        keys.push(node.key)
        if (node.children) visit(node.children)
      }
    }
  }
  visit(nodes)
  return keys
}

/** 转义后的 data-tree-path 选择器，路径里的引号和反斜杠都按属性值处理。 */
function pathSelector(path: string): string {
  return `[data-tree-path="${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
}

interface SidebarProps {
  treeData: TreeNodeData[]
  items: WorkspaceItem[]
  activePath: string
  sortKey: TreeSortKey
  sortOrder: TreeSortOrder
  onSortKeyChange: (key: TreeSortKey) => void
  onSortOrderToggle: () => void
  onOpen: (path: string) => void
  onGlobalSearch: () => void
  onNewNote: (parentPath: string) => void
  onNewFolder: (parentPath: string) => void
  onNewFromTemplate: (parentPath: string) => void
  onSaveAs: (path: string) => void
  onReveal: (path: string) => void
  onDelete: (path: string) => void
  onMoveNote: (path: string, targetFolder: string) => void
  canUndoMove: boolean
  onUndoMove: () => void
  onRenameEntry: (path: string, name: string) => Promise<boolean>
  renameRequest: { path: string; nonce: number } | null
  onRefresh: () => void
  expandedKeys: string[]
  onExpandedKeysChange: (keys: string[]) => void
}

export function Sidebar({
  treeData,
  items,
  activePath,
  sortKey,
  sortOrder,
  onSortKeyChange,
  onSortOrderToggle,
  onOpen,
  onGlobalSearch,
  onNewNote,
  onNewFolder,
  onNewFromTemplate,
  onSaveAs,
  onReveal,
  onDelete,
  onMoveNote,
  canUndoMove,
  onUndoMove,
  onRenameEntry,
  renameRequest,
  onRefresh,
  expandedKeys,
  onExpandedKeysChange,
}: SidebarProps) {
  const [blankMenu, setBlankMenu] = useState<{
    x: number
    y: number
    left?: number
    top?: number
  } | null>(null)
  const blankMenuRef = useRef<HTMLDivElement | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  // 先渲染再量菜单实际高度；底部不够时整体翻到鼠标上方。
  useLayoutEffect(() => {
    if (!blankMenu) return
    const element = blankMenuRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const viewport = window.visualViewport
    const placement = placeContextMenu({
      x: blankMenu.x,
      y: blankMenu.y,
      width: rect.width,
      height: rect.height,
      viewportWidth: viewport?.width ?? window.innerWidth,
      viewportHeight: viewport?.height ?? window.innerHeight,
    })
    if (blankMenu.left === placement.left && blankMenu.top === placement.top) return
    setBlankMenu((previous) =>
      previous ? { ...previous, left: placement.left, top: placement.top } : previous,
    )
  }, [blankMenu])

  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const renameEntryRef = useRef(onRenameEntry)
  renameEntryRef.current = onRenameEntry
  const onMoveNoteRef = useRef(onMoveNote)
  onMoveNoteRef.current = onMoveNote
  // 拖拽自动展开发生在 pointer 回调里，用 ref 读最新的展开状态和 setter。
  const expandedKeysRef = useRef(expandedKeys)
  expandedKeysRef.current = expandedKeys
  const onExpandedKeysChangeRef = useRef(onExpandedKeysChange)
  onExpandedKeysChangeRef.current = onExpandedKeysChange

  // 拖拽过程中只切换 DOM class，不 setState：大文件树不会因为 pointermove 重渲染。
  const dropHoverRef = useRef<{ element: HTMLElement; className: string } | null>(null)
  // 同一行内连续 pointermove 时复用解析结果，避免重复查询 DOM。
  const hoverRowCacheRef = useRef<{
    row: HTMLElement
    title: HTMLElement
    hover: DropHover
  } | null>(null)
  // 拖拽结束后浏览器仍会补发一次 click，需要吞掉，避免顺便打开别的笔记。
  const suppressClickRef = useRef(false)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
    }
  }, [])

  const clearDropHover = () => {
    const current = dropHoverRef.current
    if (!current) return
    current.element.classList.remove(current.className)
    dropHoverRef.current = null
  }

  const setDropHover = (element: HTMLElement | null, className: string) => {
    const current = dropHoverRef.current
    if (
      current?.element === element &&
      current.className === className &&
      element.classList.contains(className)
    ) {
      return
    }
    if (current) current.element.classList.remove(current.className)
    if (!element) {
      dropHoverRef.current = null
      return
    }
    element.classList.add(className)
    dropHoverRef.current = { element, className }
  }

  /** 用 DOM 的 data 属性确定悬停目标，不读尺寸、不遍历 treeData。 */
  const hoveredDrop = (
    target: HTMLElement,
  ): { hover: DropHover; title: HTMLElement | null } | null => {
    // 整行（含展开箭头、缩进空白）都算这一行，避免落在箭头上去根目录。
    const row = target.closest<HTMLElement>('.ant-tree-treenode')
    if (row) {
      const cached = hoverRowCacheRef.current
      if (cached?.row === row) return { hover: cached.hover, title: cached.title }
      const title = row.querySelector<HTMLElement>('.tree-title')
      const path = title?.dataset.treePath
      if (!title || !path) return null
      const hover: DropHover =
        title.dataset.treeKind === 'folder'
          ? { kind: 'folder', path }
          : { kind: 'note', path }
      hoverRowCacheRef.current = { row, title, hover }
      return { hover, title }
    }
    if (target.closest('.sidebar-header')) return null
    // 树空白处：移到笔记区根目录。
    return { hover: { kind: 'root' }, title: null }
  }

  // Tauri 在 Windows 上接管了 WebView2 的文件拖放（dragDropEnabled 默认开启），
  // 原生 HTML5 DnD 不会触发；这里改用 pointer 事件，同时保留拖 .md 文件进窗口的能力。
  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType === 'touch') return
    const title = (event.target as HTMLElement).closest<HTMLElement>('.tree-title')
    const path = title?.dataset.treePath
    const sourceKind = title?.dataset.treeKind
    if (!title || !path || (sourceKind !== 'note' && sourceKind !== 'folder')) return
    // 上一条拖拽可能是在窗口外松开而没收到 pointerup，先清掉再开始。
    dragCleanupRef.current?.()

    const sourceTitle = title
    const startX = event.clientX
    const startY = event.clientY
    let active = false
    let dropFolder: string | null = null
    // 本次拖拽中自动展开过的目录；松手时按放置位置决定是否收回。
    const autoExpanded = new Set<string>()
    let autoExpandTimer = 0
    let autoExpandFolder: string | null = null
    let rehighlightTimer = 0

    // 拖拽时不要选中树里的文字；选中状态会在激活时清理掉。
    const blockSelect = (selectEvent: Event) => selectEvent.preventDefault()

    const cancelAutoExpand = () => {
      if (autoExpandTimer) {
        window.clearTimeout(autoExpandTimer)
        autoExpandTimer = 0
      }
      autoExpandFolder = null
    }

    const expandFolder = (folder: string) => {
      if (expandedKeysRef.current.includes(folder)) return
      autoExpanded.add(folder)
      const next = Array.from(
        new Set([...expandedKeysRef.current, ...autoExpanded, folder]),
      )
      onExpandedKeysChangeRef.current(next)
    }

    /** 悬停在折叠目录上超过 0.3s 自动展开，方便一拖直达多层目录。 */
    const scheduleAutoExpand = (folder: string) => {
      if (expandedKeysRef.current.includes(folder) || autoExpanded.has(folder)) {
        cancelAutoExpand()
        return
      }
      if (autoExpandTimer && autoExpandFolder === folder) return
      cancelAutoExpand()
      autoExpandFolder = folder
      autoExpandTimer = window.setTimeout(() => {
        autoExpandTimer = 0
        autoExpandFolder = null
        if (!active) return
        if (expandedKeysRef.current.includes(folder) || autoExpanded.has(folder)) return
        expandFolder(folder)
        // 展开后 rc-tree 可能重建行节点，按路径重新点亮该文件夹行；
        // 指针此时仍停在这个文件夹上，子目录会插在它下面。
        dropFolder = folder
        const rehighlight = () => {
          if (!active || dropFolder !== folder) return
          highlightFolderRow(folder)
        }
        window.requestAnimationFrame(rehighlight)
        // rc-tree 的行替换可能晚于首帧，再补一次；用户已经移到别的行就跳过。
        rehighlightTimer = window.setTimeout(() => {
          rehighlightTimer = 0
          rehighlight()
        }, 80)
      }, 300)
    }

    /**
     * 松手/取消时恢复：放置目录不在自动展开目录或其子目录里，就把该目录收回去；
     * 放进去了则保留展开，方便直接看到移动后的文件。
     */
    const restoreAutoExpand = (folder: string | null) => {
      if (autoExpanded.size === 0) return
      const collapsing = new Set(autoExpandedToCollapse(autoExpanded, folder))
      autoExpanded.clear()
      if (collapsing.size === 0) return
      const current = expandedKeysRef.current
      const next = current.filter((key) => !collapsing.has(key))
      if (next.length !== current.length) onExpandedKeysChangeRef.current(next)
    }

    const highlightFolderRow = (folder: string): boolean => {
      const title = containerRef.current?.querySelector<HTMLElement>(
        pathSelector(folder),
      )
      if (!title) return false
      setDropHover(title, 'tree-drop-hover')
      return true
    }

    const updateTarget = (
      target: EventTarget | null,
      allowAutoExpand = true,
    ) => {
      const element = target instanceof HTMLElement ? target : null
      if (!element || !containerRef.current?.contains(element)) {
        cancelAutoExpand()
        dropFolder = null
        clearDropHover()
        return
      }
      const info = hoveredDrop(element)
      const resolved = info
        ? resolveMoveDrop(path, sourceKind as 'note' | 'folder', info.hover)
        : null
      if (!info || !resolved?.allowed) {
        cancelAutoExpand()
        dropFolder = null
        clearDropHover()
        return
      }
      dropFolder = resolved.folder
      if (info.hover.kind === 'root') {
        setDropHover(containerRef.current, 'tree-drop-root')
      } else {
        setDropHover(info.title, 'tree-drop-hover')
      }

      if (allowAutoExpand && info.hover.kind === 'folder') {
        scheduleAutoExpand(info.hover.path)
      } else {
        cancelAutoExpand()
      }
    }

    const cleanup = () => {
      cancelAutoExpand()
      if (rehighlightTimer) {
        window.clearTimeout(rehighlightTimer)
        rehighlightTimer = 0
      }
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerCancel, true)
      window.removeEventListener('pointerout', onPointerOut, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onPointerCancel)
      document.removeEventListener('selectstart', blockSelect, true)
      containerRef.current?.classList.remove('tree-drag-active')
      document.body.classList.remove('tree-dragging')
      sourceTitle.classList.remove('tree-drag-source')
      hoverRowCacheRef.current = null
      dropFolder = null
      clearDropHover()
      dragCleanupRef.current = null
    }

    const cancelDrag = () => {
      restoreAutoExpand(null)
      cleanup()
    }

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!active) {
        if (moveEvent.buttons === 0) {
          cancelDrag()
          return
        }
        const dx = moveEvent.clientX - startX
        const dy = moveEvent.clientY - startY
        if (dx * dx + dy * dy < 16) return
        active = true
        hoverRowCacheRef.current = null
        containerRef.current?.classList.add('tree-drag-active')
        document.body.classList.add('tree-dragging')
        sourceTitle.classList.add('tree-drag-source')
        window.getSelection()?.removeAllRanges()
      }
      moveEvent.preventDefault()
      updateTarget(moveEvent.target)
    }

    const finish = (folder: string | null) => {
      const wasActive = active
      if (wasActive) restoreAutoExpand(folder)
      cleanup()
      if (!wasActive) return
      // click 在 pointerup 之后补发；先标记，由容器的 capture 阶段吞掉。
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      if (folder !== null) onMoveNoteRef.current(path, folder)
    }

    const onPointerUp = (upEvent: PointerEvent) => {
      if (!active) {
        cleanup()
        return
      }
      // 用抬起位置重新确认目标，避免最后一次 pointermove 与 pointerup 之间换了行。
      updateTarget(upEvent.target, false)
      finish(dropFolder)
    }

    const onPointerCancel = () => cancelDrag()

    // 指针离开窗口时收不到 pointerup，取消拖拽，避免状态卡住。
    const onPointerOut = (outEvent: PointerEvent) => {
      if (!outEvent.relatedTarget) cancelDrag()
    }

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') cancelDrag()
    }

    dragCleanupRef.current = cleanup
    document.addEventListener('selectstart', blockSelect, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerCancel, true)
    window.addEventListener('pointerout', onPointerOut, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onPointerCancel)
  }

  const startRename = useCallback((path: string) => {
    const container = containerRef.current
    if (!container) return
    const selector = pathSelector(path)
    const node = container.querySelector<HTMLElement>(selector)
    if (!node) return

    renameInputRef.current?.remove()
    const rect = node.getBoundingClientRect()
    const original = renameDraftFromPath(path) || node.textContent || ''
    const input = document.createElement('input')
    input.className = 'tree-rename-input'
    input.value = original
    input.style.left = `${rect.left}px`
    input.style.top = `${rect.top}px`
    input.style.width = `${Math.max(rect.width, 140)}px`
    document.body.appendChild(input)
    renameInputRef.current = input

    let finished = false
    const finish = (commit: boolean) => {
      if (finished) return
      finished = true
      const value = input.value.trim()
      input.remove()
      if (renameInputRef.current === input) renameInputRef.current = null
      if (commit && value && value !== original) {
        void renameEntryRef.current(path, value)
      }
    }

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        finish(true)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        finish(false)
      }
    })
    input.addEventListener('blur', () => finish(true))
    // 右键菜单关闭时可能把焦点收回去；短时间内持续确保输入框持有焦点，
    // 用户一旦点击别处或开始按键就立刻停止，不会抢用户操作。
    const stopFocusing = () => {
      window.clearInterval(focusTimer)
      document.removeEventListener('pointerdown', stopFocusing, true)
      document.removeEventListener('keydown', stopFocusing, true)
    }
    const focusInput = () => {
      if (!input.isConnected) {
        stopFocusing()
        return
      }
      if (document.activeElement !== input) {
        input.focus()
        input.select()
      }
    }
    const focusDeadline = Date.now() + 600
    const focusTimer = window.setInterval(() => {
      if (Date.now() > focusDeadline) {
        stopFocusing()
        return
      }
      focusInput()
    }, 40)
    document.addEventListener('pointerdown', stopFocusing, true)
    document.addEventListener('keydown', stopFocusing, true)
    requestAnimationFrame(focusInput)
  }, [])

  useEffect(() => {
    if (!renameRequest) return
    let cancelled = false
    let attempts = 0
    let timer = 0
    const tryStart = () => {
      if (cancelled) return
      const node = containerRef.current?.querySelector(pathSelector(renameRequest.path))
      // 新建条目、展开父目录和重命名请求可能在同一批 React 更新里；
      // 节点还没挂上 DOM 时等下一帧再试，避免输入框丢失。
      if (!node && attempts < 12) {
        attempts += 1
        window.requestAnimationFrame(tryStart)
        return
      }
      startRename(renameRequest.path)
    }
    // 等右键菜单关闭/焦点恢复后再创建输入框，否则焦点会被菜单收走。
    timer = window.setTimeout(tryStart, 30)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [renameRequest?.nonce, renameRequest?.path, startRename])

  useEffect(() => {
    return () => {
      renameInputRef.current?.remove()
    }
  }, [])

  // 把回调放进 ref：文件列表很大时，光标移动导致 App 重渲染，
  // Tree 的 titleRender/onSelect 仍然保持同一引用，避免整棵树重算。
  const callbacksRef = useRef({
    items,
    onOpen,
    onNewNote,
    onNewFolder,
    onNewFromTemplate,
    onSaveAs,
    onReveal,
    onDelete,
    onRefresh,
    canUndoMove,
    onUndoMove,
  })
  callbacksRef.current = {
    items,
    onOpen,
    onNewNote,
    onNewFolder,
    onNewFromTemplate,
    onSaveAs,
    onReveal,
    onDelete,
    onRefresh,
    canUndoMove,
    onUndoMove,
  }

  const [focusedPath, setFocusedPath] = useState(activePath)
  // 任意格式文件不可打开；用两次点击间隔判断双击，避免依赖 Tree 的 onDoubleClick。
  const lastFileClickRef = useRef<{ path: string; time: number } | null>(null)

  useEffect(() => {
    if (activePath) setFocusedPath(activePath)
  }, [activePath])

  useEffect(() => {
    if (focusedPath && !items.some((item) => item.path === focusedPath)) {
      setFocusedPath(activePath)
    }
  }, [activePath, focusedPath, items])

  const titleRender = useCallback(
    (node: unknown) => {
      const data = node as TreeNodeData
      const callbacks = callbacksRef.current
      const created = data.created.slice(0, 10)
      const modified = data.modified.slice(0, 10)
      const undoItems = callbacks.canUndoMove
        ? [
            { key: 'undoMove', label: '撤销移动' },
            { type: 'divider' as const },
          ]
        : []
      const menuItems =
        data.kind === 'folder'
          ? [
              ...undoItems,
              { key: 'newNote', label: '新建文件' },
              { key: 'newFolder', label: '新建文件夹' },
              { key: 'newFromTemplate', label: '按模板新建文件' },
              { type: 'divider' as const },
              { key: 'reveal', label: '在文件系统中显示' },
              { key: 'rename', label: '重命名' },
              { key: 'delete', label: '删除' },
            ]
          : data.kind === 'file'
            ? [
                ...undoItems,
                { key: 'reveal', label: '在文件系统中显示' },
                { type: 'divider' as const },
                { key: 'rename', label: '重命名' },
                { key: 'delete', label: '删除' },
              ]
            : [
                ...undoItems,
                { key: 'saveAs', label: '另存为' },
                { key: 'reveal', label: '在文件系统中显示' },
                { type: 'divider' as const },
                { key: 'rename', label: '重命名' },
                { key: 'delete', label: '删除' },
              ]

      return (
        <Dropdown
          trigger={['contextMenu']}
          menu={{
            items: menuItems,
            onClick: ({ key, domEvent }) => {
              domEvent.stopPropagation()
              if (key === 'undoMove') callbacks.onUndoMove()
              if (key === 'newNote') callbacks.onNewNote(data.key)
              if (key === 'newFolder') callbacks.onNewFolder(data.key)
              if (key === 'newFromTemplate') callbacks.onNewFromTemplate(data.key)
              if (key === 'saveAs') callbacks.onSaveAs(data.key)
              if (key === 'reveal') callbacks.onReveal(data.key)
              if (key === 'rename') startRename(data.key)
              if (key === 'delete') callbacks.onDelete(data.key)
            },
          }}
        >
          <span
            className="tree-title"
            data-tree-path={data.key}
            data-tree-kind={data.kind}
            title={`${data.title}\n创建日期：${created}\n修改日期：${modified}${
              data.kind === 'note' ? '\n拖动到文件夹可移动' : ''
            }${data.kind === 'file' ? '\n双击打开会提示不支持此格式' : ''}`}
            onContextMenu={() => setFocusedPath(data.key)}
          >
            {data.kind === 'folder' ? (
              (data.children?.length ?? 0) > 0 ? (
                <FolderOpenOutlined className="tree-icon folder" />
              ) : (
                <FolderOutlined className="tree-icon folder empty" />
              )
            ) : (
              <FileTextOutlined
                className={`tree-icon ${data.kind === 'file' ? 'file' : 'note'}`}
              />
            )}
            <span className="tree-label">{data.title}</span>
          </span>
        </Dropdown>
      )
    },
    [],
  )

  const handleTreePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target !== containerRef.current && !target.closest('.ant-tree')) return
    containerRef.current?.focus({ preventScroll: true })
  }

  const handleTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey)) return
    if (event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return
    if (!callbacksRef.current.canUndoMove) return
    event.preventDefault()
    event.stopPropagation()
    callbacksRef.current.onUndoMove()
  }

  const selectedKeys = useMemo(
    () => (focusedPath ? [focusedPath] : []),
    [focusedPath],
  )

  const handleExpand = useCallback(
    (keys: React.Key[]) => {
      onExpandedKeysChange(keys.map(String))
    },
    [onExpandedKeysChange],
  )

  const handleSelect = useCallback((keys: React.Key[], info: { node: { key?: React.Key } }) => {
    const path = String(info.node.key ?? keys[0] ?? '')
    if (path) setFocusedPath(path)
    const item = callbacksRef.current.items.find((candidate) => candidate.path === path)
    if (item?.kind === 'folder') {
      onExpandedKeysChange(
        expandedKeys.includes(path)
          ? expandedKeys.filter((key) => key !== path)
          : [...expandedKeys, path],
      )
      return
    }
    if (item?.kind === 'file') {
      const now = Date.now()
      const last = lastFileClickRef.current
      if (last && last.path === path && now - last.time < 450) {
        lastFileClickRef.current = null
        message.warning('不支持打开此格式的文件')
      } else {
        lastFileClickRef.current = { path, time: now }
      }
      return
    }
    lastFileClickRef.current = null
    if (item?.kind === 'note') callbacksRef.current.onOpen(path)
  }, [expandedKeys, onExpandedKeysChange])

  // 路径已经由 meta.yaml 映射到 items / activePath，这里只展开祖先目录并选中，
  // 不重新扫描磁盘、也不遍历整棵树。
  const locateActiveNote = useCallback(() => {
    const path = activePath
    if (!path) {
      message.info('当前没有打开的笔记')
      return
    }
    const item = callbacksRef.current.items.find((candidate) => candidate.path === path)
    if (!item) {
      message.info('当前标签不在文件目录中')
      return
    }
    setFocusedPath(path)
    const nextExpanded = [...expandedKeys]
    let expandedChanged = false
    for (const key of ancestorFolders(path)) {
      if (!nextExpanded.includes(key)) {
        nextExpanded.push(key)
        expandedChanged = true
      }
    }
    if (expandedChanged) onExpandedKeysChange(nextExpanded)
    // 等折叠目录展开、目标行真正渲染后再滚动，折叠状态下节点还不存在。
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const container = containerRef.current
        if (!container) return
        container
          .querySelector<HTMLElement>(pathSelector(path))
          ?.scrollIntoView({ block: 'center' })
      })
    })
  }, [activePath, expandedKeys, onExpandedKeysChange])

  return (
    <div
      ref={containerRef}
      className="sidebar-inner"
      tabIndex={0}
      onPointerDownCapture={handleTreePointerDown}
      onKeyDown={handleTreeKeyDown}
      onPointerDown={handlePointerDown}
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return
        suppressClickRef.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
      onContextMenu={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('.tree-title')) return
        event.preventDefault()
        setBlankMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      <div className="sidebar-header">
        <span>文件目录</span>
        <div className="sidebar-actions">
          <Button
            size="small"
            type="text"
            icon={<AimOutlined />}
            title="定位当前笔记"
            aria-label="定位当前笔记"
            onClick={locateActiveNote}
          />
          <Button
            size="small"
            type="text"
            icon={<SearchOutlined />}
            title="全局搜索"
            onClick={onGlobalSearch}
          />
          <div className="sidebar-sort">
          <Dropdown
            trigger={['click']}
            menu={{
              selectable: true,
              selectedKeys: [sortKey],
              items: [
                { key: 'created', label: '创建日期' },
                { key: 'modified', label: '修改日期' },
                { key: 'name', label: '名称' },
              ],
              onClick: ({ key }) => onSortKeyChange(key as TreeSortKey),
            }}
          >
            <Button size="small" type="text" className="sort-menu-button" title="排序方式">
              <AlignLeftOutlined />
              <DownOutlined style={{ fontSize: 8, marginLeft: 2 }} />
            </Button>
          </Dropdown>
          <Button
            size="small"
            type="text"
            title={sortOrder === 'asc' ? '升序' : '降序'}
            onClick={onSortOrderToggle}
          >
            <span className="sort-direction">
              {sortOrder === 'asc' ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
              <span className="sort-bar" />
            </span>
          </Button>
          </div>
        </div>
      </div>
      <Tree
        blockNode
        expandedKeys={expandedKeys}
        onExpand={handleExpand}
        selectedKeys={selectedKeys}
        treeData={treeData as never}
        titleRender={titleRender}
        switcherIcon={() => null}
        autoExpandParent={false}
        defaultExpandParent={false}
        onSelect={handleSelect}
      />

      {blankMenu && (
        <>
          <div
            className="context-menu-backdrop"
            onClick={() => setBlankMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault()
              setBlankMenu(null)
            }}
          />
          <div
            ref={blankMenuRef}
            className="context-menu"
            style={{ left: blankMenu.left ?? blankMenu.x, top: blankMenu.top ?? blankMenu.y }}
          >
            <Menu
              items={[
                ...(canUndoMove
                  ? [
                      { key: 'undoMove', label: '撤销移动' },
                      { type: 'divider' as const },
                    ]
                  : []),
                { key: 'newNote', label: '新建文件' },
                { key: 'newFolder', label: '新建文件夹' },
                { key: 'newFromTemplate', label: '按模板新建文件' },
                { type: 'divider' as const },
                { key: 'refresh', label: '刷新' },
              ]}
              onClick={({ key }) => {
                if (key === 'undoMove') onUndoMove()
                if (key === 'newNote') onNewNote('')
                if (key === 'newFolder') onNewFolder('')
                if (key === 'newFromTemplate') onNewFromTemplate('')
                if (key === 'refresh') onRefresh()
                setBlankMenu(null)
              }}
            />
          </div>
        </>
      )}
    </div>
  )
}
