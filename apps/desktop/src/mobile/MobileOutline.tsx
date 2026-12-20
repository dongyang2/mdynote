/**
 * 移动端大纲面板（右抽屉的内容）。
 *
 * 树构建、缩进基准、折叠 id 全部来自 core/outlineTree.ts —— 和桌面端
 * shell/Outline.tsx 同一套，所以折叠状态写进 ui-state.json 后两边通用。
 * 这里只负责触屏尺寸的渲染：行更高、点一下直接跳转并关抽屉。
 */
import { useEffect, useMemo, useRef } from 'react'
import { DownOutlined, RightOutlined } from '@ant-design/icons'
import type { HeadingInfo } from '../editor/editorState'
import {
  buildOutlineTree,
  collectOutlineIds,
  flattenVisibleOutline,
  isLegacyPositionKeys,
  outlineBaseLevel,
  type OutlineNode,
} from '../core/outlineTree'

interface Props {
  headings: HeadingInfo[]
  activePos: number | null
  /** undefined = 这篇还没有折叠记录，按「默认折叠」处理（只露出顶层标题）。 */
  collapsedKeys: string[] | undefined
  onCollapsedChange: (keys: string[]) => void
  onSelect: (pos: number) => void
}

export default function MobileOutline({
  headings,
  activePos,
  collapsedKeys,
  onCollapsedChange,
  onSelect,
}: Props) {
  const bodyRef = useRef<HTMLDivElement>(null)

  const tree = useMemo(() => buildOutlineTree(headings), [headings])
  const baseLevel = useMemo(() => outlineBaseLevel(headings), [headings])
  const { ids, posToId } = useMemo(() => collectOutlineIds(tree), [tree])
  const idSet = useMemo(() => new Set(ids), [ids])

  // 默认折叠：所有带子项的标题都折叠，只露出顶层
  const defaultCollapsed = useMemo(() => {
    const result: string[] = []
    const visit = (nodes: OutlineNode[]) => {
      for (const node of nodes) {
        if (node.children.length > 0) result.push(node.id)
        visit(node.children)
      }
    }
    visit(tree)
    return result
  }, [tree])

  // 旧版记录存的是 pos，按「没有记录」处理，顺手用新 id 重写一遍
  const usableKeys = useMemo(() => {
    if (collapsedKeys === undefined) return defaultCollapsed
    if (isLegacyPositionKeys(collapsedKeys)) return defaultCollapsed
    return collapsedKeys
  }, [collapsedKeys, defaultCollapsed])
  const effectiveCollapsed = useMemo(
    () => usableKeys.filter((id) => idSet.has(id)),
    [usableKeys, idSet],
  )
  const collapsedSet = useMemo(() => new Set(effectiveCollapsed), [effectiveCollapsed])
  const rows = useMemo(() => flattenVisibleOutline(tree, collapsedSet), [tree, collapsedSet])
  const activeId = activePos === null ? null : posToId.get(activePos) ?? null

  // 和桌面端一致：只有高亮章节真的换了才滚，避免标题位置平移时大纲乱跳
  useEffect(() => {
    if (!activeId) return
    const active = bodyRef.current?.querySelector<HTMLElement>('.mobile-outline-item.active')
    active?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const toggle = (id: string) => {
    onCollapsedChange(
      effectiveCollapsed.includes(id)
        ? effectiveCollapsed.filter((key) => key !== id)
        : [...effectiveCollapsed, id],
    )
  }

  if (headings.length === 0) {
    return <div style={EMPTY}>这篇笔记还没有标题</div>
  }

  return (
    <div ref={bodyRef}>
      {rows.map((node) => {
        const collapsed = collapsedSet.has(node.id)
        const hasChildren = node.children.length > 0
        return (
          <div
            key={node.id}
            style={{ ...ROW, paddingLeft: 10 + Math.max(0, node.level - baseLevel) * 14 }}
          >
            {hasChildren ? (
              <button
                type="button"
                style={TOGGLE}
                aria-label={collapsed ? '展开子标题' : '折叠子标题'}
                onClick={() => toggle(node.id)}
              >
                {collapsed ? <RightOutlined /> : <DownOutlined />}
              </button>
            ) : (
              <span style={TOGGLE_SPACER} />
            )}
            <button
              type="button"
              className={`mobile-outline-item level-${node.level} ${node.id === activeId ? 'active' : ''}`}
              style={{
                ...ITEM,
                color: node.id === activeId ? '#b08a5a' : '#3f3a33',
                fontWeight: node.id === activeId ? 700 : 500,
              }}
              onClick={() => onSelect(node.pos)}
            >
              {node.text}
            </button>
          </div>
        )
      })}
    </div>
  )
}

const EMPTY = {
  padding: '18px 14px',
  fontSize: 13,
  color: '#a39a8b',
} as const

const ROW = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 44,
  paddingRight: 8,
  borderBottom: '1px solid #f1ebdd',
} as const

const TOGGLE = {
  width: 32,
  minWidth: 32,
  height: 44,
  border: 'none',
  background: 'transparent',
  color: '#a39a8b',
  fontSize: 13,
  lineHeight: 1,
} as const

const TOGGLE_SPACER = {
  width: 32,
  minWidth: 32,
  display: 'inline-block',
} as const

const ITEM = {
  flex: 1,
  minWidth: 0,
  minHeight: 44,
  padding: '8px 4px',
  border: 'none',
  background: 'transparent',
  textAlign: 'left' as const,
  fontSize: 14,
  color: '#3f3a33',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap' as const,
} as const
