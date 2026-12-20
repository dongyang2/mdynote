import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Button } from 'antd'
import { DownOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import type { Editor } from '@tiptap/core'
import type { HeadingInfo } from '../editor/editorState'
import {
  buildOutlineTree,
  collectOutlineIds,
  flattenVisibleOutline,
  isLegacyPositionKeys,
  outlineBaseLevel,
  type OutlineNode,
} from '../core/outlineTree'

interface OutlineProps {
  editor: Editor
  headings: HeadingInfo[]
  activePos: number | null
  activeColor: string
  width: number
  visible: boolean
  onToggle: () => void
  notePath: string
  collapsedKeys?: string[]
  defaultCollapsed: boolean
  onCollapsedChange: (keys: string[]) => void
}

interface OutlineRowProps {
  node: OutlineNode
  baseLevel: number
  active: boolean
  collapsed: boolean
  onSelect: (position: number) => void
  onToggle: (id: string) => void
}

const OutlineRow = memo(function OutlineRow({
  node,
  baseLevel,
  active,
  collapsed,
  onSelect,
  onToggle,
}: OutlineRowProps) {
  return (
    <div
      className={`outline-row level-${node.level}`}
      style={{ paddingLeft: Math.max(0, node.level - baseLevel) * 14 }}
    >
      {node.children.length > 0 ? (
        <button
          type="button"
          className="outline-toggle"
          title={collapsed ? '展开子标题' : '折叠子标题'}
          onClick={(event) => {
            event.stopPropagation()
            onToggle(node.id)
          }}
        >
          {collapsed ? <RightOutlined /> : <DownOutlined />}
        </button>
      ) : (
        <span className="outline-toggle-spacer" />
      )}
      <button
        className={`outline-item level-${node.level} ${active ? 'active' : ''}`}
        title={node.text}
        onClick={() => onSelect(node.pos)}
      >
        {node.text}
      </button>
    </div>
  )
})

export function Outline({
  editor,
  headings,
  activePos,
  activeColor,
  width,
  visible,
  onToggle,
  notePath,
  collapsedKeys,
  defaultCollapsed,
  onCollapsedChange,
}: OutlineProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const tree = useMemo(() => buildOutlineTree(headings), [headings])
  const baseLevel = useMemo(() => outlineBaseLevel(headings), [headings])
  const { ids: allIds, posToId } = useMemo(() => collectOutlineIds(tree), [tree])

  const idSet = useMemo(() => new Set(allIds), [allIds])
  const legacyPositionKeys = isLegacyPositionKeys(collapsedKeys)
  const hasUsableRecord = collapsedKeys !== undefined && !legacyPositionKeys
  const effectiveCollapsed = useMemo(() => {
    const source = hasUsableRecord
      ? (collapsedKeys as string[])
      : defaultCollapsed
        ? allIds
        : []
    return source.filter((id) => idSet.has(id))
  }, [collapsedKeys, hasUsableRecord, defaultCollapsed, allIds, idSet])
  const collapsedSet = useMemo(
    () => new Set(effectiveCollapsed),
    [effectiveCollapsed],
  )
  const activeId = activePos === null ? null : posToId.get(activePos) ?? null

  useEffect(() => {
    // 切换标签时 App 会先传入空标题（等新笔记的标题解析出来），
    // 这时不能拿空/旧标题去初始化，否则会把新笔记保存的折叠状态覆盖掉。
    if (!notePath || headings.length === 0) return
    if (hasUsableRecord) return
    onCollapsedChange(defaultCollapsed ? allIds : [])
  }, [
    allIds,
    defaultCollapsed,
    hasUsableRecord,
    headings.length,
    notePath,
    onCollapsedChange,
  ])

  const rows = useMemo(
    () => flattenVisibleOutline(tree, collapsedSet),
    [tree, collapsedSet],
  )

  // 只在高亮章节真的换了才滚动；行位置平移不再触发，避免大纲栏乱跳。
  useEffect(() => {
    if (!activeId) return
    const active = bodyRef.current?.querySelector<HTMLElement>('.outline-item.active')
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' })
    }
  }, [activeId])

  const selectHeading = useCallback(
    (position: number) => {
      editor.chain().focus().setTextSelection(position + 1).run()
      const dom = editor.view.domAtPos(position + 1).node
      const element =
        dom.nodeType === Node.ELEMENT_NODE
          ? (dom as HTMLElement)
          : dom.parentElement
      element?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [editor],
  )

  const toggleCollapsed = useCallback(
    (id: string) => {
      // 用当前实际可见的折叠项，顺便丢掉已不存在的旧标题 id。
      const current = effectiveCollapsed
      onCollapsedChange(
        current.includes(id)
          ? current.filter((key) => key !== id)
          : [...current, id],
      )
    },
    [effectiveCollapsed, onCollapsedChange],
  )

  if (!visible) {
    return (
      <button className="outline-collapsed" onClick={onToggle} title="展开大纲">
        <RightOutlined />
        <span>大纲</span>
      </button>
    )
  }

  const style = {
    width,
    '--outline-active-color': activeColor,
  } as CSSProperties

  return (
    <aside className="outline" style={style}>
      <div className="outline-header">
        <span>大纲</span>
        <Button
          size="small"
          type="text"
          icon={<LeftOutlined />}
          onClick={onToggle}
          title="收起大纲"
        />
      </div>
      <div className="outline-body" ref={bodyRef}>
        {headings.length === 0 ? (
          <div className="outline-empty">还没有标题</div>
        ) : (
          rows.map((node) => (
            <OutlineRow
              key={node.id}
              node={node}
              baseLevel={baseLevel}
              active={node.id === activeId}
              collapsed={collapsedSet.has(node.id)}
              onSelect={selectHeading}
              onToggle={toggleCollapsed}
            />
          ))
        )}
      </div>
    </aside>
  )
}
