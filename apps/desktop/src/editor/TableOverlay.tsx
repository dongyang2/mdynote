import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Dropdown } from 'antd'
import { PlusOutlined, TableOutlined } from '@ant-design/icons'
import type { Editor } from '@tiptap/core'

interface Point {
  x: number
  y: number
}

interface TableControls {
  right: Point
  bottom: Point
  menu: Point
}

interface TableOverlayProps {
  editor: Editor
  scrollRef: React.RefObject<HTMLDivElement | null>
}

/**
 * 表格边缘的加号：
 * - 右侧中间：加一列
 * - 下方中间：加一行
 * 另外右上角给一个表格菜单（插入/删除/合并），全部走 TipTap 现成命令。
 */
export function TableOverlay({ editor, scrollRef }: TableOverlayProps) {
  const [controls, setControls] = useState<TableControls | null>(null)
  const tableRef = useRef<HTMLTableElement | null>(null)
  const frameRef = useRef<number | null>(null)

  const measure = useCallback(() => {
    const container = scrollRef.current
    if (!container) {
      setControls(null)
      return
    }

    const { $from } = editor.state.selection
    let depth = -1
    for (let d = $from.depth; d > 0; d -= 1) {
      if ($from.node(d).type.name === 'table') {
        depth = d
        break
      }
    }
    if (depth < 0) {
      tableRef.current = null
      setControls(null)
      return
    }

    const node = editor.view.nodeDOM($from.before(depth)) as HTMLElement | null
    const table = (
      node?.tagName === 'TABLE' ? node : node?.querySelector('table')
    ) as HTMLTableElement | null
    if (!table) {
      tableRef.current = null
      setControls(null)
      return
    }
    tableRef.current = table

    const containerRect = container.getBoundingClientRect()
    const tableRect = table.getBoundingClientRect()
    const left = tableRect.left - containerRect.left + container.scrollLeft
    const top = tableRect.top - containerRect.top + container.scrollTop

    setControls({
      right: { x: left + tableRect.width + 8, y: top + tableRect.height / 2 - 11 },
      bottom: { x: left + tableRect.width / 2 - 11, y: top + tableRect.height + 8 },
      menu: { x: left + tableRect.width - 28, y: top - 30 },
    })
  }, [editor, scrollRef])

  useEffect(() => {
    const schedule = () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
      frameRef.current = requestAnimationFrame(measure)
    }

    schedule()
    editor.on('selectionUpdate', schedule)
    editor.on('transaction', schedule)
    const container = scrollRef.current
    container?.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      editor.off('selectionUpdate', schedule)
      editor.off('transaction', schedule)
      container?.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [editor, scrollRef, measure])

  const focusCell = (selector: string): boolean => {
    const table = tableRef.current
    if (!table) return false
    const cell = table.querySelector(selector) as HTMLElement | null
    if (!cell) return false
    const position = editor.view.posAtDOM(cell, 0)
    editor.chain().focus().setTextSelection(position + 1).run()
    return true
  }

  const addRow = () => {
    if (!focusCell('tr:last-child > td:first-child, tr:last-child > th:first-child')) return
    editor.chain().focus().addRowAfter().run()
  }

  const addColumn = () => {
    if (
      !focusCell(
        'tr:first-child > td:last-child, tr:first-child > th:last-child',
      )
    ) {
      return
    }
    editor.chain().focus().addColumnAfter().run()
  }

  const menuItems = [
    { key: 'addRowBefore', label: '上方插入行' },
    { key: 'addRowAfter', label: '下方插入行' },
    { key: 'addColumnBefore', label: '左侧插入列' },
    { key: 'addColumnAfter', label: '右侧插入列' },
    { type: 'divider' as const },
    { key: 'deleteRow', label: '删除本行' },
    { key: 'deleteColumn', label: '删除本列' },
    { key: 'deleteTable', label: '删除表格' },
    { type: 'divider' as const },
    { key: 'mergeCells', label: '合并单元格' },
    { key: 'splitCell', label: '拆分单元格' },
  ]

  const handleMenuClick = ({ key }: { key: string }) => {
    const chain = editor.chain().focus()
    switch (key) {
      case 'addRowBefore':
        chain.addRowBefore().run()
        break
      case 'addRowAfter':
        chain.addRowAfter().run()
        break
      case 'addColumnBefore':
        chain.addColumnBefore().run()
        break
      case 'addColumnAfter':
        chain.addColumnAfter().run()
        break
      case 'deleteRow':
        chain.deleteRow().run()
        break
      case 'deleteColumn':
        chain.deleteColumn().run()
        break
      case 'deleteTable':
        chain.deleteTable().run()
        break
      case 'mergeCells':
        chain.mergeCells().run()
        break
      case 'splitCell':
        chain.splitCell().run()
        break
      default:
        break
    }
  }

  if (!controls) return null

  return (
    <div className="table-overlay">
      <button
        className="table-plus table-plus-right"
        style={{ left: controls.right.x, top: controls.right.y }}
        title="右侧加一列"
        onClick={addColumn}
      >
        <PlusOutlined />
      </button>
      <button
        className="table-plus table-plus-bottom"
        style={{ left: controls.bottom.x, top: controls.bottom.y }}
        title="下方加一行"
        onClick={addRow}
      >
        <PlusOutlined />
      </button>
      <div className="table-menu" style={{ left: controls.menu.x, top: controls.menu.y }}>
        <Dropdown
          menu={{ items: menuItems, onClick: handleMenuClick }}
          trigger={['click']}
        >
          <Button size="small" type="text" icon={<TableOutlined />} title="表格菜单" />
        </Dropdown>
      </div>
    </div>
  )
}
