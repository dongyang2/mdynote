import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { createExtensions } from '../editor/extensions'
import { findInDocument } from '../editor/find'
import { FindBar } from './FindBar'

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

async function mount(props: Parameters<typeof FindBar>[0]) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<FindBar {...props} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function typeTerm(value: string) {
  const input = container!.querySelector<HTMLInputElement>('.find-bar input')
  expect(input).not.toBeNull()
  await typeInto(input!, value)
}

async function typeReplacement(value: string) {
  const input = container!.querySelectorAll<HTMLInputElement>('.find-bar input')[1]
  expect(input).toBeDefined()
  await typeInto(input, value)
}

function replaceButton() {
  return [...container!.querySelectorAll('button')].find(
    (button) => button.textContent?.replace(/\s+/g, '') === '替换',
  )!
}

function selectAt(from: number, to = from) {
  editor!.commands.setTextSelection({ from, to })
}

function selection() {
  return editor!.state.selection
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

describe('FindBar 从光标继续查找', () => {
  it('Ctrl+F 输入关键词后，下一处从当前光标位置开始', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    expect(matches).toHaveLength(3)
    // 光标放在第二处之前
    selectAt(matches[1].from - 2)
    await mount({ editor, open: true, onClose: vi.fn() })
    await typeTerm('foo')

    const next = container!.querySelector<HTMLButtonElement>('button[title="下一个"]')!
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selection().from).toBe(matches[1].from)
    expect(selection().to).toBe(matches[1].to)
  })

  it('点击正文改变光标后，再找下一个从新光标位置开始', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    selectAt(matches[0].from)
    await mount({ editor, open: true, onClose: vi.fn() })
    await typeTerm('foo')
    const next = container!.querySelector<HTMLButtonElement>('button[title="下一个"]')!
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selection().from).toBe(matches[0].from)

    // 模拟用户点击到第三处之前
    selectAt(matches[2].from - 1)
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selection().from).toBe(matches[2].from)
    expect(selection().to).toBe(matches[2].to)
  })

  it('在文档末尾找下一个会绕回第一处；找上一个从光标往前算', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    selectAt(matches[2].to + 3)
    await mount({ editor, open: true, onClose: vi.fn() })
    await typeTerm('foo')
    const next = container!.querySelector<HTMLButtonElement>('button[title="下一个"]')!
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selection().from).toBe(matches[0].from)

    const prev = container!.querySelector<HTMLButtonElement>('button[title="上一个"]')!
    await act(async () => {
      prev.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selection().from).toBe(matches[2].from)
  })

  it('替换从当前光标往后找下一处，替换后光标停在被替换文本末尾', async () => {
    editor = makeEditor('foo bar foo baz foo')
    const matches = findInDocument(editor, 'foo')
    // 光标放在第二处之前：替换应命中第二处，而不是从头第一处
    selectAt(matches[1].from - 2)
    await mount({ editor, open: true, onClose: vi.fn() })
    await typeTerm('foo')
    await typeReplacement('XX')
    await act(async () => {
      replaceButton().click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(editor.state.doc.textContent).toBe('foo bar XX baz foo')
    expect(selection().from).toBe(matches[1].from + 2)
    expect(selection().to).toBe(matches[1].from + 2)

    // 再点一次替换：从替换后的光标位置继续，命中第三处
    await act(async () => {
      replaceButton().click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(editor.state.doc.textContent).toBe('foo bar XX baz XX')
  })

  it('纯文本单处替换也从 textarea 当前选区往后找，并移动光标', async () => {
    editor = makeEditor('')
    const textarea = document.createElement('textarea')
    textarea.value = 'foo bar foo baz foo'
    document.body.appendChild(textarea)
    textarea.setSelectionRange(4, 4)
    const onPlainChange = vi.fn()
    await mount({
      editor,
      open: true,
      onClose: vi.fn(),
      mode: 'plain',
      plainValue: textarea.value,
      plainTextareaRef: { current: textarea },
      onPlainChange,
    })
    await typeTerm('foo')
    await typeReplacement('XX')
    await act(async () => {
      replaceButton().click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onPlainChange).toHaveBeenCalledWith('foo bar XX baz foo', 10, 10)
  })

  it('纯文本模式也按 textarea 当前选区找下一处', async () => {
    editor = makeEditor('')
    const textarea = document.createElement('textarea')
    textarea.value = 'foo bar foo baz foo'
    document.body.appendChild(textarea)
    textarea.setSelectionRange(4, 4)
    const plainMatches = [
      { from: 0, to: 3 },
      { from: 8, to: 11 },
      { from: 16, to: 19 },
    ]
    await mount({
      editor,
      open: true,
      onClose: vi.fn(),
      mode: 'plain',
      plainValue: textarea.value,
      plainTextareaRef: { current: textarea },
      onPlainChange: vi.fn(),
    })
    await typeTerm('foo')
    const next = container!.querySelector<HTMLButtonElement>('button[title="下一个"]')!
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(textarea.selectionStart).toBe(plainMatches[1].from)
    expect(textarea.selectionEnd).toBe(plainMatches[1].to)

    // 点击到第一处之前，再找下一个应回到第一处
    textarea.setSelectionRange(0, 0)
    await act(async () => {
      next.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(textarea.selectionStart).toBe(plainMatches[0].from)
    expect(textarea.selectionEnd).toBe(plainMatches[0].to)
  })
})
