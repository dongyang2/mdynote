import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { createExtensions } from '../editor/extensions'
import { findInDocument } from '../editor/find'
import MobileFindBar from './MobileFindBar'

let root: Root | null = null
let container: HTMLDivElement | null = null
let editor: Editor | null = null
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

async function mount(props: Parameters<typeof MobileFindBar>[0]) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<MobileFindBar {...props} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function findInput() {
  return container!.querySelector<HTMLInputElement>('.find-input')!
}

function replaceInput() {
  return container!.querySelector<HTMLInputElement>('.find-replace-input')!
}

function count() {
  return container!.querySelector('[aria-label="匹配计数"]')!.textContent
}

function button(label: string) {
  return container!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
}

function textButton(label: string) {
  return [...container!.querySelectorAll('button')].find(
    (item) => item.textContent?.replace(/\s+/g, '') === label,
  )!
}

async function click(target: HTMLElement) {
  await act(async () => {
    target.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function selectAt(from: number, to = from) {
  editor!.commands.setTextSelection({ from, to })
}

beforeEach(() => {
  container = null
  root = null
  editor = null
})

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

describe('移动端笔记内查找', () => {
  it('输入时只高亮全部、不自动跳；下一个/上一个从当前光标算，计数跟着变', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    expect(matches).toHaveLength(3)
    await mount({ editor, onClose: vi.fn(), onNotice: vi.fn() })

    await typeInto(findInput(), 'foo')

    // 只高亮，不跳：光标还在开头，当前匹配未标出
    expect(document.querySelectorAll('.search-hit')).toHaveLength(3)
    expect(document.querySelectorAll('.search-hit-current')).toHaveLength(0)
    expect(editor.state.selection.from).toBe(1)
    expect(count()).toBe('0/3')

    await click(button('下一个'))
    expect(editor.state.selection.from).toBe(matches[0].from)
    expect(editor.state.selection.to).toBe(matches[0].to)
    expect(count()).toBe('1/3')
    expect(document.querySelectorAll('.search-hit-current')).toHaveLength(1)
    // 跳完把查找框 blur 掉（收起键盘），编辑器也不聚焦（保持浏览态）
    expect(document.activeElement).not.toBe(findInput())
    expect(document.activeElement?.className ?? '').not.toContain('ProseMirror')

    await click(button('下一个'))
    expect(editor.state.selection.from).toBe(matches[1].from)
    expect(count()).toBe('2/3')

    // 上一个从当前选区起点往前找
    await click(button('上一个'))
    expect(editor.state.selection.from).toBe(matches[0].from)
    expect(count()).toBe('1/3')
  })

  it('在文档末尾点下一个会绕回第一处', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    selectAt(matches[2].to + 3)
    await mount({ editor, onClose: vi.fn(), onNotice: vi.fn() })
    await typeInto(findInput(), 'foo')

    await click(button('下一个'))
    expect(editor.state.selection.from).toBe(matches[0].from)
  })

  it('替换从当前光标往后找下一处；全部替换一次换完', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    // 光标放在第二处之前：替换应命中第二处，而不是从头第一处
    selectAt(matches[1].from - 2)
    await mount({ editor, onClose: vi.fn(), onNotice: vi.fn() })
    await typeInto(findInput(), 'foo')
    await typeInto(replaceInput(), 'XX')

    await click(textButton('替换'))
    expect(editor.state.doc.textContent).toBe('foo bar XX baz foo')
    expect(editor.state.selection.from).toBe(matches[1].from + 2)

    // 再点一次：从替换后的光标继续 → 第三处
    await click(textButton('替换'))
    expect(editor.state.doc.textContent).toBe('foo bar XX baz XX')

    // 全部替换
    await act(async () => {
      ;(function () {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        )!.set!
        setter.call(findInput(), 'XX')
        findInput().dispatchEvent(new Event('input', { bubbles: true }))
      })()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await typeInto(replaceInput(), 'Y')
    await click(textButton('全部替换'))
    expect(editor.state.doc.textContent).toBe('foo bar Y baz Y')
  })

  it('公式内部的匹配置换会提示、不改文档；关闭时清掉高亮', async () => {
    editor = makeEditor('公式 $a+b$ 在这里')
    const onNotice = vi.fn()
    const onClose = vi.fn()
    await mount({ editor, onClose, onNotice })

    await typeInto(findInput(), 'a+b')
    // 匹配到了但还没跳：计数 0/N（和桌面一致）
    expect(count()).toBe('0/1')
    const before = JSON.stringify(editor.state.doc.toJSON())
    await click(textButton('替换'))
    expect(onNotice).toHaveBeenCalledWith('当前匹配在公式内部，暂不支持替换')
    // 公式匹配不改文档
    expect(JSON.stringify(editor.state.doc.toJSON())).toBe(before)

    await click(button('关闭查找'))
    expect(onClose).toHaveBeenCalled()
    // 关闭时清高亮
    expect(document.querySelectorAll('.search-hit')).toHaveLength(0)
  })
})
