import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { highlightKey } from './codeBlock'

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

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy()
  }
  document.body.innerHTML = ''
})

/** 直接读插件状态里的装饰，避免依赖 jsdom 里 React NodeView 的异步渲染。 */
function highlightedClasses(editor: Editor): string[] {
  const decorations = highlightKey.getState(editor.state)
  if (!decorations) return []
  return decorations
    .find()
    .map((decoration) => {
      const attrs = (
        decoration as unknown as { type?: { attrs?: Record<string, unknown> } }
      ).type?.attrs
      return String(attrs?.class ?? '')
    })
    .filter(Boolean)
}

describe('代码高亮增量更新', () => {
  it('代码块之外的编辑不会丢掉已有高亮', () => {
    const editor = createEditor('第一段\n\n```ts\nconst answer = 42\n```\n\n结尾段\n')
    const before = highlightedClasses(editor)
    expect(before.length).toBeGreaterThan(0)
    expect(before).toContain('hljs-keyword')
    expect(before).toContain('hljs-number')

    // 在代码块之前插入文字：装饰位置应随映射平移，而不是重建或丢失
    editor.view.dispatch(editor.state.tr.insertText('后面加的字', 2))

    const after = highlightedClasses(editor)
    expect(after.length).toBe(before.length)
    expect(after).toContain('hljs-keyword')
    expect(after).toContain('hljs-number')
  })

  it('代码块内编辑会重新高亮该块', () => {
    const editor = createEditor('```ts\nconst answer = 42\n```\n')
    expect(highlightedClasses(editor)).toContain('hljs-keyword')

    // 在代码块内容开头插入关键字，应重新词法分析并产生新的关键字装饰
    editor.view.dispatch(editor.state.tr.insertText('function ', 1))
    const after = highlightedClasses(editor)
    expect(after).toContain('hljs-keyword')

    // 把数字改成字符串字面量，确认装饰跟着内容变化
    const numberAt = editor.state.doc.textContent.indexOf('42') + 1
    editor.view.dispatch(
      editor.state.tr.insertText('"x"', numberAt, numberAt + 2),
    )
    expect(highlightedClasses(editor)).toContain('hljs-string')
  })
})
