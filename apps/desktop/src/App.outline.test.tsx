import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

function outlineItems(): HTMLElement[] {
  return Array.from(container!.querySelectorAll<HTMLElement>('.outline-item'))
}

function tab(path: string): HTMLElement | null {
  return container!.querySelector<HTMLElement>(`.tab[data-tab-path="${path}"]`)
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('大纲折叠状态', () => {
  it('切换标签再切回来后，折叠/展开状态仍保留', async () => {
    await mountApp()
    const toggle = container!.querySelector<HTMLButtonElement>('.outline-toggle')
    expect(toggle).not.toBeNull()

    await act(async () => {
      toggle!.click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const toggledCount = outlineItems().length
    expect(toggledCount).toBeGreaterThan(0)

    // 打开另一篇笔记
    const secondNote = container!.querySelector<HTMLElement>(
      '.sidebar .tree-title[data-tree-path="随笔/第二篇.md"]',
    )
    expect(secondNote).not.toBeNull()
    await act(async () => {
      secondNote!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(container!.querySelector('.tab.active')?.getAttribute('data-tab-path')).toBe(
      '随笔/第二篇.md',
    )

    // 切回第一篇，折叠状态应恢复
    expect(tab('随笔/第一篇.md')).not.toBeNull()
    await act(async () => {
      tab('随笔/第一篇.md')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(container!.querySelector('.tab.active')?.getAttribute('data-tab-path')).toBe(
      '随笔/第一篇.md',
    )
    expect(outlineItems()).toHaveLength(toggledCount)
  })
})
