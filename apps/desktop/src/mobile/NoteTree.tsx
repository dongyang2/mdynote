/**
 * 移动端笔记树。
 *
 * 桌面端靠鼠标 hover + 右键菜单做重命名/删除，手机上这两样都没有，
 * 所以这里用「长按一行」弹出操作菜单（和字号、字色一样的浮层），点行本身是打开/展开。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DownOutlined, PaperClipOutlined, RightOutlined } from '@ant-design/icons'
import { sortEntries } from './sort'
import type { SortState } from './sort'
import TreeMenu, { RenameDialog, type TreeMenuAnchor, type TreeMenuItem } from './TreeMenu'

export interface Entry {
  path: string
  name: string
  title: string
  kind: string
  id: string | null
  /** Markdown frontmatter 里的 modified；旧笔记可能没有。 */
  headerModified?: string | null
  /** Rust 扫描返回的毫秒时间戳 */
  created: number
  modified: number
}

interface Node {
  entry: Entry
  children: Node[]
}

const S = {
  row: {
    display: 'flex',
    alignItems: 'center',
    padding: '12px 12px',
    borderBottom: '1px solid #eee7d9',
    background: '#fff',
  } as const,
  name: { flex: 1, minWidth: 0 } as const,
  rowPress: { userSelect: 'none', WebkitUserSelect: 'none' } as const,
  title: {
    fontSize: 15,
    fontWeight: 600,
    color: '#2b2721',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } as const,
  sub: { fontSize: 11, color: '#a39a8b', overflow: 'hidden', textOverflow: 'ellipsis' } as const,
} as const

function buildTree(entries: Entry[]): Node[] {
  const nodes = new Map<string, Node>()
  for (const entry of entries) {
    nodes.set(entry.path, { entry, children: [] })
  }
  const roots: Node[] = []
  for (const node of nodes.values()) {
    const slash = node.entry.path.lastIndexOf('/')
    if (slash < 0) {
      roots.push(node)
      continue
    }
    const parent = nodes.get(node.entry.path.slice(0, slash))
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

interface Props {
  entries: Entry[]
  query: string
  /**
   * 展开的文件夹相对路径。undefined 表示还没有记录（默认全部展开），
   * 和桌面端 ui-state 里的 treeExpanded 是同一个字段，两边共用。
   */
  expanded: string[] | undefined
  onExpandedChange: (next: string[]) => void
  sort: SortState
  onOpen: (entry: Entry) => void
  onRename: (entry: Entry, name: string) => void
  onDelete: (entry: Entry) => void
  onMove: (entry: Entry, targetFolder: string) => void
  /** 在某个文件夹里新建笔记（文件夹的行菜单里有这个入口）。 */
  onCreateNote?: (folderPath: string) => void
  /** 在某个文件夹里新建子文件夹。 */
  onCreateFolder?: (folderPath: string) => void
}

export default function NoteTree({
  entries,
  query,
  expanded,
  onExpandedChange,
  sort,
  onOpen,
  onRename,
  onDelete,
  onMove,
  onCreateNote,
  onCreateFolder,
}: Props) {
  // 长按弹出的操作菜单（锚在那一行上）；移动是第二层菜单
  const [menu, setMenu] = useState<{ entry: Entry; anchor: TreeMenuAnchor } | null>(null)
  const [moveMenu, setMoveMenu] = useState<{ entry: Entry; anchor: TreeMenuAnchor } | null>(null)
  const [renameTarget, setRenameTarget] = useState<Entry | null>(null)
  // 滑动时可能被当成点击：手指移动超过阈值后，吞掉紧跟着的 click
  const touchRef = useRef<{ y: number; moved: boolean } | null>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  // 长按计时
  const pressRef = useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null)

  const keyword = query.trim().toLowerCase()
  // 和桌面端一致：不支持的格式也照样显示在树里（点开时提醒无法打开）
  const usable = useMemo(
    () =>
      entries.filter(
        (entry) => entry.kind === 'note' || entry.kind === 'folder' || entry.kind === 'file',
      ),
    [entries],
  )
  const visible = useMemo(() => {
    if (!keyword) return usable
    // 搜索时只看笔记，且忽略层级，直接平铺匹配结果
    return usable.filter(
      (entry) =>
        entry.kind === 'note' &&
        (entry.title.toLowerCase().includes(keyword) ||
          entry.path.toLowerCase().includes(keyword)),
    )
  }, [usable, keyword])

  // 建树前先排平铺列表：同一父节点下文件夹和笔记用同一个键排序
  const ordered = useMemo(() => sortEntries(visible, sort), [visible, sort])
  const tree = useMemo(() => buildTree(ordered), [ordered])

  // 没有记录时默认全部展开；一旦用户折叠过，就以显式列表为准
  const expandedSet = useMemo(
    () => (expanded ? new Set(expanded) : null),
    [expanded],
  )

  const toggle = (path: string) => {
    const folders = usable.filter((entry) => entry.kind === 'folder').map((entry) => entry.path)
    const next = new Set(expandedSet ?? folders)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    onExpandedChange([...next])
  }

  const cancelPress = () => {
    const press = pressRef.current
    if (press) {
      window.clearTimeout(press.timer)
      pressRef.current = null
    }
  }

  // 列表一滚动、或按返回键时把菜单收起来，别让菜单停在一个已经移走的行旁边
  const closePopups = useCallback(() => {
    setMenu(null)
    setMoveMenu(null)
    setRenameTarget(null)
  }, [])

  useEffect(() => {
    const scroller = treeRef.current?.closest('[data-drawer-body]') as HTMLElement | null
    const target: HTMLElement | Window = scroller ?? window
    target.addEventListener('scroll', closePopups, { passive: true })
    window.addEventListener('popstate', closePopups)
    return () => {
      target.removeEventListener('scroll', closePopups)
      window.removeEventListener('popstate', closePopups)
    }
  }, [closePopups])

  // 安卓返回键由 MainActivity 问前端（window.__mdynoteHandleBack）：
  // 有菜单/重命名对话框时先关它，返回键就不会直接退出 App
  useEffect(() => {
    if (!menu && !moveMenu && !renameTarget) return
    const globalWindow = window as unknown as { __mdynoteHandleTreeBack?: () => boolean }
    const handle = () => {
      closePopups()
      return true
    }
    globalWindow.__mdynoteHandleTreeBack = handle
    return () => {
      if (globalWindow.__mdynoteHandleTreeBack === handle) delete globalWindow.__mdynoteHandleTreeBack
    }
  }, [menu, moveMenu, renameTarget, closePopups])

  useEffect(() => () => cancelPress(), [])

  // 长按：450ms 不动就弹菜单；途中移动超过 10px 算滚动，取消
  const startPress = (entry: Entry, event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return
    const touch = event.touches[0]
    cancelPress()
    const timer = window.setTimeout(() => {
      if (!pressRef.current) return
      pressRef.current.fired = true
      // 菜单跟着「长按的位置」走：用按下时的手指坐标当锚点（不是整行的矩形）。
      // 手指在哪，菜单就贴在那：横向从手指处往右（超屏由 TreeMenu 夹回），
      // 纵向在手指下面、放不下翻到手指上面。
      setMenu({
        entry,
        anchor: {
          top: touch.clientY,
          bottom: touch.clientY,
          left: touch.clientX,
          right: touch.clientX,
        },
      })
      // 长按松手那一下不要让「点击」再把它打开/展开
      if (touchRef.current) touchRef.current.moved = true
    }, 450)
    pressRef.current = { timer, x: touch.clientX, y: touch.clientY, fired: false }
  }

  const movePress = (event: React.TouchEvent<HTMLDivElement>) => {
    const press = pressRef.current
    if (!press || press.fired) return
    const touch = event.touches[0]
    if (!touch) return
    if (Math.abs(touch.clientX - press.x) > 10 || Math.abs(touch.clientY - press.y) > 10) {
      cancelPress()
    }
  }

  const endPress = () => {
    cancelPress()
  }

  const menuItems = (entry: Entry): TreeMenuItem[] => {
    const isFolder = entry.kind === 'folder'
    const items: TreeMenuItem[] = []
    if (isFolder && onCreateNote) items.push({ key: 'new-note', label: '新建笔记' })
    if (isFolder && onCreateFolder) items.push({ key: 'new-folder', label: '新建文件夹' })
    items.push({ key: 'rename', label: '重命名' })
    if (entry.kind === 'note' || isFolder) items.push({ key: 'move', label: '移动' })
    items.push({ key: 'delete', label: '删除', danger: true })
    return items
  }

  /**
   * 移动目标：根目录 + 文件夹（文件夹不能移到自己或子文件夹里）。
   * 按创建时间从新到旧排：刚新建的文件夹排在最上面，不用在一长串里翻。
   */
  const moveTargets = (entry: Entry): TreeMenuItem[] => {
    const targets: TreeMenuItem[] = [{ key: '', label: '根目录' }]
    const folders = usable
      .filter(
        (item) =>
          item.kind === 'folder' &&
          item.path !== entry.path &&
          !item.path.startsWith(`${entry.path}/`),
      )
      .slice()
      .sort(
        (left, right) =>
          right.created - left.created ||
          left.path.localeCompare(right.path, 'zh-Hans-CN', { numeric: true }),
      )
    for (const item of folders) targets.push({ key: item.path, label: item.path })
    return targets
  }

  const selectMenuAction = (key: string) => {
    const current = menu
    if (!current) return
    const { entry, anchor } = current
    if (key === 'new-note') onCreateNote?.(entry.path)
    else if (key === 'new-folder') onCreateFolder?.(entry.path)
    else if (key === 'rename') setRenameTarget(entry)
    else if (key === 'move') setMoveMenu({ entry, anchor })
    else if (key === 'delete') onDelete(entry)
  }

  const renderNode = (node: Node, depth: number): React.ReactNode => {
    const { entry } = node
    const isFolder = entry.kind === 'folder'
    const isCollapsed = isFolder && expandedSet !== null && !expandedSet.has(entry.path)
    const showChildren = isFolder && !isCollapsed && node.children.length > 0

    return (
      <div key={entry.path}>
        <div
          data-path={entry.path}
          style={{ ...S.row, ...S.rowPress, paddingLeft: 12 + depth * 16 }}
          onTouchStart={(event) => startPress(entry, event)}
          onTouchMove={movePress}
          onTouchEnd={endPress}
          onTouchCancel={endPress}
          onContextMenu={(event) => event.preventDefault()}
          onClick={() => {
            if (isFolder) toggle(entry.path)
            else onOpen(entry)
          }}
        >
          <div style={S.name}>
            <div style={S.title}>
              {isFolder ? (
                <span style={{ marginRight: 4, fontSize: 11, color: '#a39a8b' }}>
                  {isCollapsed ? <RightOutlined /> : <DownOutlined />}
                </span>
              ) : entry.kind === 'file' ? (
                <span style={{ marginRight: 4, fontSize: 12, color: '#a39a8b' }}>
                  <PaperClipOutlined />
                </span>
              ) : null}
              {isFolder ? entry.name : entry.title}
            </div>
            <div style={S.sub}>
              {entry.kind === 'folder' ? `${node.children.length} 项` : entry.path}
            </div>
          </div>
        </div>

        {showChildren ? node.children.map((child) => renderNode(child, depth + 1)) : null}
      </div>
    )
  }

  if (visible.length === 0) {
    return (
      <div style={{ ...S.row }}>
        <div style={S.title}>{keyword ? '没有匹配的笔记' : '这个笔记区里没有 .md 文件'}</div>
      </div>
    )
  }

  return (
    <div
      ref={treeRef}
      style={{ paddingBottom: 28 }}
      onTouchStart={(event) => {
        const touch = event.touches[0]
        touchRef.current = { y: touch.clientY, moved: false }
      }}
      onTouchMove={(event) => {
        const state = touchRef.current
        if (!state) return
        const touch = event.touches[0]
        if (Math.abs(touch.clientY - state.y) > 10) state.moved = true
      }}
      onClickCapture={(event) => {
        // 菜单/重命名对话框是 portal 到 body 的，但在 React 树里仍挂在下面：
        // 它们的点击不能被长按后的点击守卫吞掉
        const target = event.target as HTMLElement | null
        if (
          target &&
          typeof target.closest === 'function' &&
          (target.closest('[role="menu"]') || target.closest('[role="dialog"]'))
        ) {
          return
        }
        // 滑完松手的那一下不算点击（否则会误开菜单、甚至点到「移动」）
        if (touchRef.current?.moved) {
          event.stopPropagation()
          event.preventDefault()
          touchRef.current.moved = false
        }
      }}
      onTouchEnd={() => {
        // click 在 touchend 之后立刻触发，等它过去再复位
        window.setTimeout(() => {
          if (touchRef.current) touchRef.current.moved = false
        }, 350)
      }}
    >
      {tree.map((node) => renderNode(node, 0))}
      {menu ? (
        <TreeMenu
          anchor={menu.anchor}
          items={menuItems(menu.entry)}
          onSelect={selectMenuAction}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {moveMenu ? (
        <TreeMenu
          anchor={moveMenu.anchor}
          title={`把「${moveMenu.entry.name}」移动到`}
          items={moveTargets(moveMenu.entry)}
          onSelect={(key) => {
            onMove(moveMenu.entry, key)
            setMoveMenu(null)
          }}
          onClose={() => setMoveMenu(null)}
        />
      ) : null}
      {renameTarget ? (
        <RenameDialog
          initial={
            renameTarget.kind === 'folder'
              ? renameTarget.name
              : renameTarget.name.replace(/\.[^.]+$/, '')
          }
          onConfirm={(value) => {
            onRename(renameTarget, value)
            setRenameTarget(null)
          }}
          onCancel={() => setRenameTarget(null)}
        />
      ) : null}
    </div>
  )
}
