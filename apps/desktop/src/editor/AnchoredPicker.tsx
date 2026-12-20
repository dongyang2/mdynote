/**
 * 锚定在触发器上方的小浮层。
 *
 * 移动端专用（桌面端仍然用 antd）：原生 `<select>` 在 Android 上渲染成系统白框 + 三角，
 * 和工具栏/代码块的风格不搭。这里用「触发器 + 固定定位浮层」自己画。
 *
 * 定位算法：调用方传入触发器的 `getBoundingClientRect()`，浮层贴着按钮上沿往上弹；
 * 左侧做屏幕夹取，太高时内部滚动。
 */
import { CheckOutlined } from '@ant-design/icons'

export interface PickerOption {
  value: string
  label: string
}

export interface AnchoredPickerState {
  left: number
  /** 浮层底边距视口底部的距离（= window.innerHeight - 触发器顶边 + 6）。 */
  bottom: number
  options: PickerOption[]
  value: string
  width?: number
  /**
   * `popup`（默认）：贴着触发器上沿弹出，适合选项少（段落类型、字号）。
   * `sheet`：从底部整宽容器升起，适合长列表（代码块的语言有 39 种，贴按钮会被屏幕顶切掉）。
   */
  variant?: 'popup' | 'sheet'
  /**
   * popup 形态默认露出几行（默认 6）。超出的部分滚动看——一屏摆全部太占地方，
   * 又会把浮层顶到屏幕外。
   */
  visibleRows?: number
  onPick: (value: string) => void
}

interface Props {
  state: AnchoredPickerState | null
  onClose: () => void
}

const INK = '#3f3a33'
const ACCENT = '#b08a5a'

export default function AnchoredPicker({ state, onClose }: Props) {
  if (!state) return null
  const sheet = state.variant === 'sheet'
  const width = state.width ?? 148
  const left = Math.max(8, Math.min(state.left, window.innerWidth - width - 8))
  // 默认露出 6 行；同时不能超过按钮上方剩下的空间，否则顶部会被切掉。
  // 注意可用空间是「视口高度 - 浮层底边偏移」，也就是触发器顶边到屏幕顶边的距离，
  // 不是 state.bottom 本身（那是离屏幕底部的距离）。
  const ROW_HEIGHT = 38
  const desiredHeight = (state.visibleRows ?? 6) * ROW_HEIGHT + 8
  const spaceAbove = window.innerHeight - state.bottom
  const popupMaxHeight = Math.max(96, Math.min(desiredHeight, spaceAbove - 8))
  return (
    <>
      <div
        onClick={(event) => {
          // 别让这次点击继续冒泡到编辑区（浏览态会因此进入编辑、弹输入法）
          event.stopPropagation()
          onClose()
        }}
        onMouseDown={(event) => event.preventDefault()}
        style={MASK}
      />
      <div
        role="listbox"
        style={
          sheet
            ? {
                position: 'fixed',
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 60,
                maxHeight: '58vh',
                overflowY: 'auto',
                padding: '10px 10px 16px',
                borderTopLeftRadius: 16,
                borderTopRightRadius: 16,
                background: '#fbfaf7',
                boxShadow: '0 -6px 24px rgba(60,48,30,0.18)',
              }
            : {
                position: 'fixed',
                left,
                bottom: state.bottom,
                zIndex: 60,
                width,
                maxHeight: popupMaxHeight,
                overflowY: 'auto',
                padding: 4,
                borderRadius: 12,
                border: '1px solid #ded7c8',
                background: '#fbfaf7',
                boxShadow: '0 8px 24px rgba(60,48,30,0.16)',
              }
        }
      >
        {sheet ? (
          <div style={{ width: 36, height: 4, borderRadius: 2, background: '#d8d0c1', margin: '0 auto 8px' }} />
        ) : null}
        {state.options.map((option) => {
          const active = option.value === state.value
          return (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={active}
              onClick={() => {
                state.onPick(option.value)
                onClose()
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                minHeight: 38,
                padding: '0 10px',
                border: 'none',
                borderRadius: 8,
                background: active ? '#efe6d6' : 'transparent',
                color: active ? ACCENT : INK,
                fontSize: 14,
                fontWeight: active ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              <span>{option.label}</span>
              {active ? <CheckOutlined style={{ fontSize: 12 }} /> : null}
            </button>
          )
        })}
      </div>
    </>
  )
}

const MASK = {
  position: 'fixed',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 59,
  background: 'rgba(28,24,19,0.28)',
} as const
