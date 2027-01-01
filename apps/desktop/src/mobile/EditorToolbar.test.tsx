import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { createExtensions } from '../editor/extensions'
import EditorToolbar from './EditorToolbar'

let root: Root | null = null
let container: HTMLDivElement | null = null
const editors: Editor[] = []

function makeEditor(markdown: string): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const instance = new Editor({
    element,
    extensions: createExtensions(),
    content: markdown,
    contentType: 'markdown',
  } as never)
  editors.push(instance)
  return instance
}

async function mount(props: Parameters<typeof EditorToolbar>[0]) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<EditorToolbar {...props} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  while (editors.length > 0) editors.pop()!.destroy()
  document.body.innerHTML = ''
})

describe('移动端编辑工具栏', () => {
  it('点工具栏空白处会退出编辑态；点按钮不会', async () => {
    const editor = makeEditor('hello world')
    const onDismiss = vi.fn()
    const onCommand = vi.fn()
    await mount({
      editor,
      onCommand,
      onInsertImage: vi.fn(),
      onDismissEditing: onDismiss,
    })

    const bar = container!.querySelector<HTMLElement>('.mobile-editor-toolbar')!
    // 点空白（栏子的 padding 区域，target 就是栏子本身）
    await act(async () => {
      bar.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)

    // 点按钮不该触发「退出编辑」
    const blockTrigger = container!.querySelector<HTMLButtonElement>(
      'button[aria-label="段落类型"]',
    )!
    await act(async () => {
      blockTrigger.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
