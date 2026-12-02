import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { readEditorState } from './editorState'

const editors: Editor[] = []

function createEditor(markdown: string): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(),
    content: markdown,
    contentType: 'markdown',
  } as never)
  editors.push(editor)
  return editor
}

function findParagraph(editor: Editor, text: string): number {
  let position = -1
  editor.state.doc.descendants((node, pos) => {
    if (position < 0 && node.type.name === 'paragraph' && node.textContent.includes(text)) {
      position = pos
    }
  })
  return position
}

afterEach(() => {
  while (editors.length > 0) editors.pop()!.destroy()
  document.body.innerHTML = ''
})

const SOURCE = [
  '# 一',
  '',
  '正文一',
  '',
  '## 列表',
  '',
  '列表下的内容',
  '',
  '### 子项',
  '',
  '子项内容',
].join('\n')

describe('readEditorState', () => {
  it('光标在 H2 下的正文时，activeHeading 是 H2', () => {
    const editor = createEditor(SOURCE)
    const position = findParagraph(editor, '列表下的内容')
    editor.commands.setTextSelection(position + 1)

    const state = readEditorState(editor)
    expect(state.activeHeading?.text).toBe('列表')
    expect(state.activeHeading?.level).toBe(2)
    expect(state.line).toBeGreaterThan(1)
    expect(state.column).toBe(1)
    expect(state.totalLines).toBeGreaterThan(state.line)
    expect(state.charCount).toBeGreaterThan(0)
  })

  it('光标在 H3 下的正文时，activeHeading 切到 H3', () => {
    const editor = createEditor(SOURCE)
    const position = findParagraph(editor, '子项内容')
    editor.commands.setTextSelection(position + 1)

    const state = readEditorState(editor)
    expect(state.activeHeading?.text).toBe('子项')
    expect(state.activeHeading?.level).toBe(3)
  })

  it('光标在第一个标题之前时没有 activeHeading', () => {
    const editor = createEditor('## 从二级开始\n\n正文')
    editor.commands.setTextSelection(1)

    const state = readEditorState(editor)
    expect(state.activeHeading?.text).toBe('从二级开始')
  })
})
