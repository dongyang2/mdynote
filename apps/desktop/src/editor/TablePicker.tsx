import { useState } from 'react'
import { Button, Popover } from 'antd'
import { TableOutlined } from '@ant-design/icons'
import type { Editor } from '@tiptap/core'

const GRID_SIZE = 8

interface TablePickerProps {
  editor: Editor
  defaultOpen?: boolean
}

/** 鼠标悬停在「表格」上时，用 8×8 网格选行列，点击即插入。 */
export function TablePicker({ editor, defaultOpen = false }: TablePickerProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null)

  const content = (
    <div className="table-picker">
      <div className="table-picker-grid">
        {Array.from({ length: GRID_SIZE }).map((_, row) =>
          Array.from({ length: GRID_SIZE }).map((__, col) => {
            const active =
              hover !== null && row <= hover.row && col <= hover.col
            return (
              <button
                key={`${row}-${col}`}
                type="button"
                className={`table-picker-cell ${active ? 'active' : ''}`}
                onMouseEnter={() => setHover({ row, col })}
                onClick={() => {
                  editor
                    .chain()
                    .focus()
                    .insertTable({
                      rows: row + 1,
                      cols: col + 1,
                      withHeaderRow: true,
                    })
                    .run()
                  setOpen(false)
                  setHover(null)
                }}
                aria-label={`插入 ${row + 1} 行 ${col + 1} 列表格`}
              />
            )
          }),
        )}
      </div>
      <div className="table-picker-label">
        {hover ? `${hover.row + 1} × ${hover.col + 1}` : '选择表格大小'}
      </div>
    </div>
  )

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setHover(null)
      }}
      trigger="hover"
      placement="bottomLeft"
      content={content}
    >
      <Button size="small" type="text" icon={<TableOutlined />} title="插入表格" />
    </Popover>
  )
}
