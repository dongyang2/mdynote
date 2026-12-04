import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { clearEditorContent, loadEditorJson, loadMarkdownContent } from './content'

const editors: Editor[] = []

function createEmptyEditor(): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(),
    content: '',
    contentType: 'markdown',
  } as never)
  editors.push(editor)
  return editor
}

function linkCount(editor: Editor): number {
  let total = 0
  editor.state.doc.descendants((node) => {
    if (node.marks.some((mark) => mark.type.name === 'link')) total += 1
  })
  return total
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy()
  }
  document.body.innerHTML = ''
})

describe('切换笔记', () => {
  it('撤销栈被清空，不会退回上一篇笔记', () => {
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, '# 笔记 A\n\n第一行')
    editor.commands.insertContentAt(1, '改')
    expect(editor.can().undo()).toBe(true)

    loadMarkdownContent(editor, '# 笔记 B\n\n第二行')
    expect(editor.can().undo()).toBe(false)

    editor.commands.undo()
    expect(editor.getMarkdown()).toContain('笔记 B')
    expect(editor.getMarkdown()).not.toContain('笔记 A')
  })

  it('清空编辑器时也不留下可撤销的历史', () => {
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, '一些内容')
    editor.commands.insertContentAt(1, 'x')
    clearEditorContent(editor)
    expect(editor.can().undo()).toBe(false)
    expect(editor.getMarkdown().trim()).toBe('')
  })
})

describe('自动链接尾巴', () => {
  it('中文尾巴不会被吞进链接，保存时也不改写正文', () => {
    const source = '开了代码（https://github.com/uw-mad-dash/Eva）。行文风格比较AI。'
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, source)

    expect(linkCount(editor)).toBe(0)
    expect(editor.getMarkdown()).toContain(source)
    expect(editor.getMarkdown()).not.toContain('](')
  })

  it('干净的裸链接也不会被改写成 Markdown 链接', () => {
    const source = '看 https://example.com/a 结束'
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, source)

    expect(linkCount(editor)).toBe(0)
    expect(editor.getMarkdown()).toContain(source)
    expect(editor.getMarkdown()).not.toContain('](')
  })

  it('正常的 Markdown 链接仍然保留', () => {
    const source = '见 [Eva](https://github.com/uw-mad-dash/Eva) 这篇。'
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, source)

    expect(linkCount(editor)).toBeGreaterThan(0)
    expect(editor.getMarkdown()).toContain('[Eva](https://github.com/uw-mad-dash/Eva)')
  })
})

describe('JSON 缓存恢复', () => {
  it('从 getJSON 恢复的内容和 Markdown 加载一致', () => {
    const editor = createEmptyEditor()
    loadMarkdownContent(editor, '# 标题\n\n正文 **加粗** 与 `代码`。\n')
    const expectedText = editor.state.doc.textContent
    const expectedSize = editor.state.doc.content.size
    const json = editor.getJSON()

    clearEditorContent(editor)
    expect(editor.state.doc.textContent).toBe('')

    loadEditorJson(editor, json)
    expect(editor.state.doc.textContent).toBe(expectedText)
    expect(editor.state.doc.content.size).toBe(expectedSize)
  })
})
