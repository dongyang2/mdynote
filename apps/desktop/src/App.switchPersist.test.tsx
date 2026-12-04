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

const editor = () => (window as unknown as { __editor?: Editor }).__editor

async function click(selector: string) {
  const element = document.querySelector<HTMLElement>(selector)
  expect(element).not.toBeNull()
  await act(async () => {
    element!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    element!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 100))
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

describe('编辑后切换标签', () => {
  it('切走再切回来，看到的是编辑后的内容', async () => {
    await mountApp()
    await click('[data-tree-path="随手记.md"]')
    const instance = editor()!
    expect(instance.state.doc.textContent).not.toContain('XEDITX')

    await act(async () => {
      instance.commands.focus('end')
      instance.commands.insertContent('XEDITX')
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(instance.state.doc.textContent).toContain('XEDITX')

    // 切到另一个标签再切回来
    await click('[data-tab-path="随笔/第一篇.md"]')
    await click('[data-tab-path="随手记.md"]')

    // 修复前：命中过期的 JSON/正文缓存，显示编辑前的内容
    expect(instance.state.doc.textContent).toContain('XEDITX')
  })
})
