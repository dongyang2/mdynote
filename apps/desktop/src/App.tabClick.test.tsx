import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mountApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  root = createRoot(container)
  await act(async () => {
    root!.render(<App />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(selector: string) {
  const element = document.querySelector<HTMLElement>(selector)
  expect(element).not.toBeNull()
  await act(async () => {
    element!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    element!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
}

const activeTab = () =>
  document.querySelector('.tab.active')?.getAttribute('data-tab-path') ?? ''

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('标签单击', () => {
  it('手抖几像素的单击仍然会切换标签（不被当成拖拽吞掉）', async () => {
    await mountApp()
    // 先点开另一篇，制造两个标签
    await click('[data-tree-path="随手记.md"]')
    expect(activeTab()).toBe('随手记.md')

    const tab = document.querySelector<HTMLElement>('[data-tab-path="随笔/第一篇.md"]')
    expect(tab).not.toBeNull()
    const rect = { x: 120, y: 20 }

    await act(async () => {
      tab!.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, clientX: rect.x, clientY: rect.y }),
      )
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          clientX: rect.x + 12,
          clientY: rect.y + 2,
        }),
      )
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          clientX: rect.x + 12,
          clientY: rect.y + 2,
        }),
      )
      // 紧接着 pointerup 就点 click（真实浏览器顺序）；suppress 的 0ms 复位还没跑到
      tab!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 120))
    })

    // 修复前：拖动超过阈值但没有落到别的标签上时，click 也被吞掉，仍停在随手记
    expect(activeTab()).toBe('随笔/第一篇.md')
  })

  it('快速划动（没按住够久）不算拖拽，单击照常切换', async () => {
    await mountApp()
    await click('[data-tree-path="随手记.md"]')
    expect(activeTab()).toBe('随手记.md')

    const tab = document.querySelector<HTMLElement>('[data-tab-path="随笔/第一篇.md"]')
    expect(tab).not.toBeNull()

    await act(async () => {
      tab!.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, clientX: 120, clientY: 20 }),
      )
      // 立刻划出 20px（间隔远小于按住阈值）→ 不应进入拖拽
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 140, clientY: 22 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 10))
      // 关键断言：只满足"移动够远"、没满足"按住够久"时不能出现拖拽态
      expect(document.querySelector('.tab.dragging')).toBeNull()
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, clientX: 140, clientY: 22 }),
      )
      tab!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 120))
    })

    expect(activeTab()).toBe('随笔/第一篇.md')
  })

  it('按住超过阈值再移动才算拖拽', async () => {
    await mountApp()
    const tab = document.querySelector<HTMLElement>('[data-tab-path="随笔/第一篇.md"]')
    expect(tab).not.toBeNull()

    await act(async () => {
      tab!.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, clientX: 120, clientY: 20 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 200))
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 140, clientY: 22 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(document.querySelector('.tab.dragging')).not.toBeNull()
  })
})
