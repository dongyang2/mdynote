/**
 * 边缘手势抽屉。
 *
 * 手机上文件树和大纲不能常驻，改成从屏幕左右边缘往中间滑出来：
 * 左边往右滑 → 左抽屉；右边往左滑 → 右抽屉。遮罩点击或反滑关闭。
 *
 * 为什么不用 React 的 onTouchMove：React 把 touchmove 挂在根节点上且是
 * passive 的，调不了 preventDefault，滑动时页面会跟着滚。这里自己
 * addEventListener 拿 { passive: false }。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import type { ReactNode } from 'react'

/** 起手必须落在这个宽度内，避免和编辑区的正常触摸打架。 */
const EDGE = 24
/** 滑过这么多像素才算「要打开」，否则回弹。 */
const THRESHOLD = 60
/** 方向判定：横向位移要明显大于纵向，才当成抽屉手势而不是滚动。 */
const AXIS_RATIO = 1.2

interface Props {
  side: 'left' | 'right'
  open: boolean
  onOpen: () => void
  onClose: () => void
  title: string
  /** 另一个抽屉开着时置 true：自己不响应手势，保证同一时间只有一个抽屉。 */
  blocked?: boolean
  /** 标题栏里、标题和关闭按钮之间的一块（换区之类的操作）。 */
  headerExtra?: ReactNode
  /** 固定在标题下面、不跟着内容滚动的一行操作（搜索框之类）。 */
  toolbar?: ReactNode
  children: ReactNode
}

interface Gesture {
  active: boolean
  axis: '' | 'x' | 'y'
  startX: number
  startY: number
  /** 起手时的展开量（px），关闭state下是 0，打开状态下是面板宽度。 */
  startOpen: number
  width: number
}

const IDLE: Gesture = { active: false, axis: '', startX: 0, startY: 0, startOpen: 0, width: 0 }

export default function SwipeDrawer({
  side,
  open,
  blocked = false,
  onOpen,
  onClose,
  title,
  headerExtra,
  toolbar,
  children,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  // 拖拽中的展开量（px）；null 表示没有手势，交给 open 决定位置
  const [drag, setDrag] = useState<number | null>(null)
  const dragRef = useRef<number | null>(null)
  const gestureRef = useRef<Gesture>(IDLE)
  // 事件监听只挂一次，用 ref 读最新的 props
  const openRef = useRef(open)
  const blockedRef = useRef(blocked)
  const callbacks = useRef({ onOpen, onClose })
  openRef.current = open
  blockedRef.current = blocked
  callbacks.current = { onOpen, onClose }

  const panelWidth = useCallback(() => {
    // offsetWidth 在面板还没布局（或测试环境）时是 0，退回到屏宽的 84%
    const measured = panelRef.current?.offsetWidth ?? 0
    return measured > 0 ? measured : Math.round(window.innerWidth * 0.84)
  }, [])

  useEffect(() => {
    const setDragBoth = (value: number | null) => {
      dragRef.current = value
      setDrag(value)
    }

    const onStart = (event: TouchEvent) => {
      // 已经有别的抽屉打开：这条手势不归我管
      if (blockedRef.current) return
      if (event.touches.length !== 1) return
      const touch = event.touches[0]
      const width = panelWidth()
      const startedOpen = openRef.current

      if (!startedOpen) {
        const atEdge =
          side === 'left'
            ? touch.clientX <= EDGE
            : touch.clientX >= window.innerWidth - EDGE
        if (!atEdge) return
      } else {
        // 已经打开时，只有从面板上起手才算拖动，遮罩上的触摸留给点击关闭
        const panel = panelRef.current
        if (!panel || !panel.contains(event.target as Node)) return
      }

      gestureRef.current = {
        active: true,
        axis: '',
        startX: touch.clientX,
        startY: touch.clientY,
        startOpen: startedOpen ? width : 0,
        width,
      }
    }

    const onMove = (event: TouchEvent) => {
      const gesture = gestureRef.current
      if (!gesture.active) return
      if (event.touches.length !== 1) {
        gestureRef.current = IDLE
        setDragBoth(null)
        return
      }
      const touch = event.touches[0]
      const dx = touch.clientX - gesture.startX
      const dy = touch.clientY - gesture.startY

      if (!gesture.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (Math.abs(dx) <= Math.abs(dy) * AXIS_RATIO) {
          // 竖直方向的手势，交还给页面滚动
          gestureRef.current = IDLE
          setDragBoth(null)
          return
        }
        gesture.axis = 'x'
      }

      // 判定成横向拖动后必须拦住默认行为，否则面板走了、页面也滚了
      if (event.cancelable) event.preventDefault()
      const delta = side === 'left' ? dx : -dx
      const next = Math.min(gesture.width, Math.max(0, gesture.startOpen + delta))
      setDragBoth(next)
    }

    const onEnd = () => {
      const gesture = gestureRef.current
      const current = dragRef.current
      gestureRef.current = IDLE
      dragRef.current = null
      setDrag(null)

      if (!gesture.active || gesture.axis !== 'x' || current === null) return
      // 阈值要按「状态变化」算：关闭状态下要滑出 60px 才开，
      // 打开状态下要缩回去 60px 才关，轻微拖动应当回弹。
      const wasOpen = gesture.startOpen > 0
      const shouldOpen = wasOpen
        ? current > gesture.width - THRESHOLD
        : current > THRESHOLD
      if (shouldOpen && !openRef.current) callbacks.current.onOpen()
      else if (!shouldOpen && openRef.current) callbacks.current.onClose()
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', onEnd)
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [side, panelWidth])

  // 抽屉打开时：竖向滚动只允许发生在抽屉自己的滚动区里，不能带动下层笔记。
  // 刻意不用 overflow:hidden —— 那会让 WebView 把 scrollY 重置成 0，笔记会跳回顶部
  // （用户反馈「滑动打开左右栏，笔记内容会移动」）。
  useEffect(() => {
    if (!open) return
    let startX = 0
    let startY = 0
    let tracking = false
    const atEdge = (body: HTMLElement, dy: number) => {
      const max = body.scrollHeight - body.clientHeight
      if (max <= 0) return true
      return dy < 0 ? body.scrollTop >= max - 1 : body.scrollTop <= 0
    }
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        tracking = false
        return
      }
      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
      tracking = true
    }
    const onMove = (event: TouchEvent) => {
      if (!tracking || event.touches.length !== 1) return
      const touch = event.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      // 横向是抽屉自己的拖动手势，不拦
      if (Math.abs(dx) > Math.abs(dy)) return
      if (Math.abs(dy) < 6) return
      // 弹在 body 上的菜单/对话框（TreeMenu、RenameDialog）自己有滚动，
      // 不能按「遮罩上的滑动」拦掉，否则列表滑不动
      const touchTarget = event.target as Element | null
      if (
        touchTarget &&
        typeof touchTarget.closest === 'function' &&
        (touchTarget.closest('[role="menu"]') || touchTarget.closest('[role="dialog"]'))
      ) {
        return
      }
      const panel = panelRef.current
      const inside = !!(panel && panel.contains(event.target as Node))
      if (!inside) {
        // 遮罩上的滑动：不能让下层笔记跟着滚
        if (event.cancelable) event.preventDefault()
        return
      }
      const body = panel ? (panel.querySelector('[data-drawer-body]') as HTMLElement | null) : null
      if (!body || atEdge(body, dy)) {
        if (event.cancelable) event.preventDefault()
      }
    }
    const onEnd = () => {
      tracking = false
    }
    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', onEnd)
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [open])

  const width = panelWidth()
  const openness = drag ?? (open ? width : 0)
  const offset =
    side === 'left'
      ? `translateX(calc(${openness}px - 100%))`
      : `translateX(calc(100% - ${openness}px))`
  const dragging = drag !== null
  const maskOpacity = Math.min(1, openness / Math.max(1, width * 0.75))

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          top: 0,
  right: 0,
  bottom: 0,
  left: 0,
          zIndex: 20,
          background: 'rgba(28,24,19,0.34)',
          opacity: maskOpacity,
          pointerEvents: openness > 0 ? 'auto' : 'none',
          transition: dragging ? 'none' : 'opacity 0.2s ease',
        }}
      />
      <aside
        ref={panelRef}
        aria-label={title}
        style={{
          position: 'fixed',
          top: 0,
          bottom: 0,
          [side]: 0,
          zIndex: 21,
          width: '84vw',
          maxWidth: 380,
          display: 'flex',
          flexDirection: 'column',
          background: '#fbfaf7',
          // 面板里的内容（工具栏）如果比面板宽，overflow:visible 会让它漏到屏幕
          // 上——抽屉关着的时候也能看见几个按钮浮在正文上面。这里裁掉。
          overflow: 'hidden',
          boxShadow: side === 'left' ? '2px 0 16px rgba(0,0,0,0.12)' : '-2px 0 16px rgba(0,0,0,0.12)',
          overscrollBehavior: 'contain',
          transform: offset,
          // 关闭时也不能让屏幕外的面板吃到触摸事件
          pointerEvents: openness > 0 ? 'auto' : 'none',
          transition: dragging ? 'none' : 'transform 0.22s ease',
          willChange: 'transform',
        }}
      >
        <div style={HEADER}>
          <span>{title}</span>
          {headerExtra ? <div style={HEADER_EXTRA}>{headerExtra}</div> : null}
          <button style={CLOSE} onClick={onClose} aria-label="关闭">
            <CloseOutlined />
          </button>
        </div>
        {toolbar ? <div style={TOOLBAR}>{toolbar}</div> : null}
        <div style={BODY} data-drawer-body>
          {children}
        </div>
      </aside>
    </>
  )
}

const HEADER = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '10px 12px',
  borderBottom: '1px solid #e4dccc',
  fontSize: 14,
  fontWeight: 700,
  color: '#3f3a33',
  background: '#fbfaf7',
} as const

const HEADER_EXTRA = {
  marginLeft: 'auto',
  marginRight: 8,
  display: 'flex',
  alignItems: 'center',
} as const

const CLOSE = {
  width: 40,
  height: 40,
  borderRadius: 8,
  border: '1px solid #e2dbcd',
  background: '#fff',
  color: '#6b6459',
  fontSize: 16,
  lineHeight: 1,
} as const

const TOOLBAR = {
  display: 'flex',
  alignItems: 'center',
  padding: '8px 12px',
  borderBottom: '1px solid #e4dccc',
  background: '#fbfaf7',
} as const

const BODY = {
  flex: 1,
  overflowY: 'auto',
  WebkitOverflowScrolling: 'touch',
  overscrollBehavior: 'contain',
} as const
