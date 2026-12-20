/**
 * 文件树里长按一行弹出的菜单 + 重命名对话框。
 *
 * 菜单挂在 document.body 上（createPortal）：抽屉面板是 transform + overflow:hidden，
 * 直接画在面板里会被裁掉，也会被面板的 transform 改变定位基准。
 *
 * 定位：贴着长按的那一行，优先向下弹；下面放不下就翻到上面；
 * 左右按屏幕边界夹取；最大高度按可用空间算，超出内部滚动；
 * 底部固定留 12px 空白，别贴着屏幕底边。
 */
import { createPortal } from 'react-dom'
import { useState } from 'react'

export interface TreeMenuAnchor {
  top: number
  bottom: number
  left: number
  right: number
}

export interface TreeMenuItem {
  key: string
  label: string
  danger?: boolean
}

interface TreeMenuProps {
  anchor: TreeMenuAnchor
  title?: string
  items: TreeMenuItem[]
  onSelect: (key: string) => void
  onClose: () => void
}

const GAP = 6
const EDGE = 8
const BOTTOM_SPACE = 16
/** 菜单项高、上下内边距、标题高：按「整行」算最大高度，别把最后一行切成半截字。
 * 这三个数和下面的行内样式是配套的固定高度，改一个要一起改。 */
const ROW_HEIGHT = 42
const PADDING_TOP = 6
const PADDING_BOTTOM = 10
const TITLE_HEIGHT = 26
/** 边框算进 maxHeight（box-sizing: border-box），不算会多露出一行的一点点 */
const BORDER = 2

export default function TreeMenu({ anchor, title, items, onSelect, onClose }: TreeMenuProps) {
  const width = 200
  const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - width - EDGE))
  const titleHeight = title ? TITLE_HEIGHT : 0
  // 底部 padding 属于可滚动内容（滚到底才出现），不算进「可见区域」，
  // 否则视口会落在某一行中间，底边那一行被切掉半截
  const chrome = titleHeight + PADDING_TOP + BORDER
  const desired = chrome + items.length * ROW_HEIGHT + PADDING_BOTTOM
  const spaceBelow = window.innerHeight - anchor.bottom - BOTTOM_SPACE
  const spaceAbove = anchor.top - BOTTOM_SPACE
  // 优先整块放下：下面放得下就向下，放不下就向上展开；
  // 只有上下都放不下（比如移动目标有几十项）才选空间大的一边，余下的靠滚动
  const fitsBelow = desired <= spaceBelow
  const fitsAbove = desired <= spaceAbove
  const below = fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove)
  const available = Math.max(chrome + ROW_HEIGHT, below ? spaceBelow : spaceAbove)
  // 只摆「放得下的整行」：maxHeight 对齐到行高倍数，初始位置不会出现半行
  const fitRows = Math.max(1, Math.floor((available - chrome) / ROW_HEIGHT))
  const maxHeight = Math.min(desired, chrome + fitRows * ROW_HEIGHT)
  const position = below
    ? { top: anchor.bottom + GAP }
    : { bottom: window.innerHeight - anchor.top + GAP }

  return createPortal(
    <>
      <div
        onClick={(event) => {
          event.stopPropagation()
          onClose()
        }}
        onMouseDown={(event) => event.preventDefault()}
        style={MASK}
      />
      <div
        role="menu"
        style={{
          position: 'fixed',
          left,
          width,
          maxHeight,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          overscrollBehavior: 'contain',
          zIndex: 66,
          padding: `${PADDING_TOP}px 4px ${PADDING_BOTTOM}px`,
          borderRadius: 12,
          border: '1px solid #ded7c8',
          background: '#fbfaf7',
          boxShadow: '0 8px 24px rgba(60,48,30,0.16)',
          boxSizing: 'border-box',
          ...position,
        }}
      >
        {title ? (
          <div
            style={{
              height: TITLE_HEIGHT,
              lineHeight: `${TITLE_HEIGHT}px`,
              padding: '0 10px',
              fontSize: 12,
              color: '#a39a8b',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              boxSizing: 'border-box',
            }}
          >
            {title}
          </div>
        ) : null}
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            onClick={() => {
              onSelect(item.key)
              onClose()
            }}
            style={{
              display: 'block',
              width: '100%',
              height: ROW_HEIGHT,
              minHeight: ROW_HEIGHT,
              padding: '0 12px',
              border: 'none',
              borderRadius: 8,
              background: 'transparent',
              textAlign: 'left',
              fontSize: 15,
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: item.danger ? '#a33a2c' : '#3f3a33',
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>,
    document.body,
  )
}

interface RenameDialogProps {
  initial: string
  onConfirm: (value: string) => void
  onCancel: () => void
}

/** 重命名对话框：居中、挂在 body 上，避免被抽屉裁掉。 */
export function RenameDialog({ initial, onConfirm, onCancel }: RenameDialogProps) {
  const [value, setValue] = useState(initial)
  return createPortal(
    <>
      <div onClick={onCancel} style={MASK} />
      <div
        role="dialog"
        style={{
          position: 'fixed',
          left: '50%',
          top: '38%',
          transform: 'translate(-50%, -50%)',
          width: Math.min(320, window.innerWidth - 32),
          zIndex: 67,
          padding: '14px 14px 12px',
          borderRadius: 14,
          border: '1px solid #ded7c8',
          background: '#fbfaf7',
          boxShadow: '0 12px 32px rgba(60,48,30,0.22)',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 700, color: '#3f3a33', marginBottom: 10 }}>
          重命名
        </div>
        <input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          style={{
            width: '100%',
            minHeight: 40,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid #d5ccba',
            fontSize: 15,
            boxSizing: 'border-box',
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              minHeight: 36,
              padding: '6px 12px',
              marginRight: 8,
              borderRadius: 8,
              border: '1px solid #c9c0ae',
              background: '#fff',
              fontSize: 14,
              color: '#3f3a33',
            }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => onConfirm(value)}
            style={{
              minHeight: 36,
              padding: '6px 14px',
              borderRadius: 8,
              border: '1px solid #b08a5a',
              background: '#b08a5a',
              fontSize: 14,
              fontWeight: 600,
              color: '#fff',
            }}
          >
            确定
          </button>
        </div>
      </div>
    </>,
    document.body,
  )
}

const MASK = {
  position: 'fixed' as const,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 65,
  background: 'rgba(28,24,19,0.28)',
}
