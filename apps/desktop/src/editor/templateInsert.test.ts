import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { loadMarkdownContent } from './content'

const editors: Editor[] = []
function make(markdown: string): Editor {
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

afterEach(() => {
  while (editors.length > 0) editors.pop()!.destroy()
  document.body.innerHTML = ''
})

describe('插入模板内容', () => {
  it('以 markdown 形式追加到文档末尾', () => {
    const editor = make('原有内容')
    editor.commands.insertContent('\n\n## 模板标题\n\n模板正文', {
      contentType: 'markdown',
    } as never)
    const text = editor.state.doc.textContent
    expect(text).toContain('原有内容')
    expect(text).toContain('模板标题')
    expect(text).toContain('模板正文')
  })

  it('加载模板正文后恢复光标位置有效', () => {
    const editor = make('# 标题\n\n正文')
    loadMarkdownContent(editor, '# 标题\n\n正文\n\n## 模板')
    expect(editor.state.selection.from).toBeGreaterThan(0)
  })
})
