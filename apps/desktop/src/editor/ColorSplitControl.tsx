import { useEffect, useState } from 'react'
import { Button, ColorPicker, Popover, Tooltip } from 'antd'
import { DownOutlined } from '@ant-design/icons'

interface ColorSplitControlProps {
  label: string
  value: string
  palette: string[]
  onApply: () => void
  onCommit: (color: string) => void
  defaultOpen?: boolean
  showApply?: boolean
  /** 选中颜色立即生效、不显示确定/取消（高亮用） */
  instant?: boolean
}

/**
 * 左侧色块：直接应用当前默认颜色。
 * 右侧箭头：打开调色板；默认选择后点「确定」才生效，instant 模式则点击即生效、没有确定/取消。
 */
export function ColorSplitControl({
  label,
  value,
  palette,
  onApply,
  onCommit,
  defaultOpen = false,
  showApply = true,
  instant = false,
}: ColorSplitControlProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    if (!open) setDraft(value)
  }, [value, open])

  const handleOpenChange = (next: boolean) => {
    if (next) setDraft(value)
    setOpen(next)
  }

  const content = (
    <div className="color-panel">
      <div className="color-grid">
        {palette.map((color) => (
          <button
            key={color}
            className={`color-chip ${draft.toLowerCase() === color.toLowerCase() ? 'selected' : ''}`}
            style={{ background: color }}
            title={color}
            onClick={() => {
              if (instant) {
                onCommit(color)
                setOpen(false)
              } else {
                setDraft(color)
              }
            }}
          />
        ))}
      </div>

      <div className="color-custom">
        <ColorPicker
          value={draft}
          disabledAlpha
          onChange={(color) => setDraft(color.toHexString())}
          onChangeComplete={(color) => {
            if (instant) {
              onCommit(color.toHexString())
              setOpen(false)
            }
          }}
        >
          <button
            type="button"
            className="color-custom-trigger"
            aria-label={`自定义${label}`}
          >
            <span
              className="color-custom-trigger-swatch"
              style={{ background: draft }}
            />
            自定义
          </button>
        </ColorPicker>
        <code>{draft}</code>
      </div>

      {!instant && (
        <div className="color-actions">
          <Button
            size="small"
            onClick={() => {
              setDraft(value)
              setOpen(false)
            }}
          >
            取消
          </Button>
          <Button
            size="small"
            className="color-confirm-button"
            onClick={() => {
              onCommit(draft)
              setOpen(false)
            }}
          >
            确定
          </Button>
        </div>
      )}
    </div>
  )

  return (
    <div className={`color-split ${showApply ? '' : 'color-split-compact'}`}>
      {showApply && (
        <Tooltip title={`应用当前${label} ${value}`}>
          <button
            type="button"
            className="color-split-swatch"
            style={{ background: value }}
            aria-label={`应用当前${label}`}
            onClick={onApply}
          />
        </Tooltip>
      )}
      <Popover
        open={open}
        onOpenChange={handleOpenChange}
        trigger="click"
        placement="bottomLeft"
        content={content}
      >
        <button
          type="button"
          className="color-split-arrow"
          aria-label={`选择${label}`}
          title={`选择${label}`}
        >
          <DownOutlined />
        </button>
      </Popover>
    </div>
  )
}
