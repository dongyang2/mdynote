import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Editor } from '@tiptap/core'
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

function editor(): Editor | undefined {
  return (window as unknown as { __editor?: Editor }).__editor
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

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('切换标签后的光标位置', () => {
  it('来回切换多次后，上一篇的光标还在原位', async () => {
    await mountApp()
    const instance = editor()
    expect(instance).toBeTruthy()

    await act(async () => {
      instance!.commands.setTextSelection(25)
    })
    const expected = instance!.state.selection.from
    expect(expected).toBe(25)

    // 点左栏另一篇（随手记），再点回来
    await click('[data-tree-path="随手记.md"]')
    await click('[data-tab-path="随笔/第一篇.md"]')

    expect(instance!.state.selection.from).toBe(expected)
  })

  it('目标笔记没有光标记录时回到开头，而不是落在末尾', async () => {
    await mountApp()
    const instance = editor()!
    // 先把上一篇的光标放到非常靠后的位置
    await act(async () => {
      instance.commands.setTextSelection(Math.max(2, instance.state.doc.content.size - 1))
    })
    // 模拟目标笔记完全没有光标记录（例如刚打开过的标签被关掉后重开）
    const debug = (window as unknown as {
      __cursorDebug?: { cursor: { current: Record<string, number> } }
    }).__cursorDebug
    expect(debug).toBeTruthy()
    delete debug!.cursor.current['随手记.md']

    await click('[data-tree-path="随手记.md"]')

    // setContent 会把上一篇的选区映射进新文档；没有记录时必须显式回到开头
    expect(instance.state.selection.from).toBe(1)
  })

  it('连续切换三篇再回来，光标都不丢', async () => {
    await mountApp()
    const instance = editor()!
    await act(async () => {
      instance.commands.setTextSelection(30)
    })

    await click('[data-tree-path="随手记.md"]')
    await act(async () => {
      instance.commands.setTextSelection(12)
    })
    await click('[data-tab-path="随笔/第一篇.md"]')
    await click('[data-tab-path="随手记.md"]')

    expect(instance.state.selection.from).toBe(12)
  })
})
