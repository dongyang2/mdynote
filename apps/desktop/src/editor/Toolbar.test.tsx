import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { Toolbar } from './Toolbar'
import { createExtensions } from './extensions'
import { DEFAULT_SETTINGS } from '../core/settings'

let root: Root | null = null
let container: HTMLDivElement | null = null
let editor: Editor | null = null
let editorElement: HTMLDivElement | null = null

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  editor?.destroy()
  container?.remove()
  editorElement?.remove()
  root = null
  container = null
  editor = null
  editorElement = null
  document.body.innerHTML = ''
})

async function mountToolbar() {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  editorElement = document.createElement('div')
  document.body.appendChild(editorElement)
  editor = new Editor({
    element: editorElement,
    extensions: createExtensions(),
    content: '打开 http://x 就可以了',
    contentType: 'markdown',
  } as never)

  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(
      <Toolbar
        editor={editor!}
        settings={DEFAULT_SETTINGS}
        onDefaultsChange={() => {}}
        onInsertMath={() => {}}
        onInsertImage={() => {}}
        onInsertTemplate={() => {}}
      />,
    )
  })
}

describe('Toolbar 字色/高亮取色器', () => {
  it('两个取色器都没有确定/取消，点色块立即生效', async () => {
    await mountToolbar()
    for (const label of ['字色', '高亮']) {
      await act(async () => {
        document
          .querySelector<HTMLButtonElement>(`button[aria-label="选择${label}"]`)
          ?.click()
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(document.querySelector('.color-actions')).toBeNull()
      expect(document.body.textContent).not.toContain('确定')
      expect(document.body.textContent).not.toContain('取消')
    }
  })
})

describe('Toolbar 行内代码按钮', () => {
  it('放在代码块按钮右边', async () => {
    await mountToolbar()
    const buttons = Array.from(container!.querySelectorAll('button'))
    const codeBlock = buttons.findIndex((button) =>
      button.querySelector('.anticon-code'),
    )
    const inlineCode = buttons.findIndex((button) =>
      button.querySelector('.inline-code-symbol'),
    )

    expect(codeBlock).toBeGreaterThanOrEqual(0)
    expect(inlineCode).toBe(codeBlock + 1)
  })

  it('点按钮把选中文字变成行内代码', async () => {
    await mountToolbar()
    const text = editor!.state.doc.textContent
    const start = text.indexOf('http://x') + 1
    await act(async () => {
      editor!.commands.setTextSelection({ from: start, to: start + 'http://x'.length })
    })

    const button = container!
      .querySelector('.inline-code-symbol')
      ?.closest('button') as HTMLButtonElement | null
    expect(button).not.toBeNull()

    await act(async () => {
      button!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(editor!.getMarkdown()).toContain('`http://x`')
    let hasInlineCode = false
    editor!.state.doc.descendants((node) => {
      if (node.type.name === 'inlineCode') hasInlineCode = true
    })
    expect(hasInlineCode).toBe(true)
  })
})
