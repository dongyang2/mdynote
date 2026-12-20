import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import SwipeDrawer from './SwipeDrawer'

let root: Root | null = null
let container: HTMLDivElement | null = null

const EDGE = 10
const INSIDE = 300

function setReactActEnvironment() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
}

async function renderDrawer(options: {
  side?: 'left' | 'right'
  open?: boolean
  onOpen?: () => void
  onClose?: () => void
}) {
  setReactActEnvironment()
  if (!container) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  }
  const onOpen = options.onOpen ?? vi.fn()
  const onClose = options.onClose ?? vi.fn()
  const props = {
    side: options.side ?? ('left' as const),
    open: options.open ?? false,
    onOpen,
    onClose,
    title: '文件树',
  }
  await act(async () => {
    root!.render(
      <SwipeDrawer {...props}>
        <div>内容</div>
      </SwipeDrawer>,
    )
  })
  return { onOpen, onClose, props }
}

/** jsdom 没有 Touch 构造器，用可带 touches 的普通事件模拟。 */
async function touch(
  type: 'touchstart' | 'touchmove' | 'touchend',
  x: number,
  y: number,
  target: EventTarget = document,
) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }],
  })
  await act(async () => {
    target.dispatchEvent(event)
  })
}

async function swipe(
  fromX: number,
  toX: number,
  options: { fromY?: number; toY?: number; target?: EventTarget } = {},
) {
  const fromY = options.fromY ?? 400
  const toY = options.toY ?? fromY
  await touch('touchstart', fromX, fromY, options.target ?? document)
  await touch('touchmove', (fromX + toX) / 2, (fromY + toY) / 2, options.target ?? document)
  await touch('touchmove', toX, toY, options.target ?? document)
  await touch('touchend', toX, toY, options.target ?? document)
}

function panel() {
  return container!.querySelector('aside') as HTMLElement
}

beforeEach(() => {
  setReactActEnvironment()
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
})

describe('SwipeDrawer 手势', () => {
  it('从左边缘右滑超过阈值打开左抽屉', async () => {
    const { onOpen } = await renderDrawer({ side: 'left' })
    await swipe(EDGE, EDGE + 120)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('滑得不够远就回弹，不触发打开', async () => {
    const { onOpen } = await renderDrawer({ side: 'left' })
    await swipe(EDGE, EDGE + 40)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('不是从边缘起手就不拦截（编辑区里的普通拖选）', async () => {
    const { onOpen } = await renderDrawer({ side: 'left' })
    await swipe(300, 460)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('竖直方向的手势交给页面滚动，不当成抽屉手势', async () => {
    const { onOpen } = await renderDrawer({ side: 'left' })
    await swipe(EDGE, EDGE + 120, { fromY: 300, toY: 700 })
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('从右边缘左滑打开右抽屉', async () => {
    const { onOpen } = await renderDrawer({ side: 'right' })
    const right = window.innerWidth - EDGE
    await swipe(right, right - 120)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('抽屉打开后，在面板上反滑回去可以关闭', async () => {
    const { onClose } = await renderDrawer({ side: 'left', open: true })
    await swipe(INSIDE, INSIDE - 500, { target: panel() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('打开状态下轻点面板不会误关闭', async () => {
    const { onOpen, onClose } = await renderDrawer({ side: 'left', open: true })
    await touch('touchstart', INSIDE, 400, panel())
    await touch('touchend', INSIDE, 400, panel())
    expect(onOpen).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('打开状态下只缩回一点点，回弹到打开', async () => {
    const { onClose } = await renderDrawer({ side: 'left', open: true })
    await swipe(INSIDE, INSIDE - 30, { target: panel() })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('遮罩点击调用 onClose', async () => {
    const { onClose } = await renderDrawer({ side: 'left', open: true })
    const mask = container!.firstElementChild as HTMLElement
    await act(async () => {
      mask.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
