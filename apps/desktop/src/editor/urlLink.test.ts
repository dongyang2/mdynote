import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { loadMarkdownContent } from './content'
import { urlLinkKey } from './urlLink'

const editors: Editor[] = []

function createEditor(markdown: string): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(),
    content: '',
    contentType: 'markdown',
  } as never)
  editors.push(editor)
  loadMarkdownContent(editor, markdown)
  return editor
}

function urlRanges(editor: Editor) {
  const set = urlLinkKey.getState(editor.state)
  if (!set) return []
  return set.find().map((decoration) => ({
    from: decoration.from,
    to: decoration.to,
    className: String(
      (decoration as unknown as { type: { attrs: Record<string, unknown> } }).type
        .attrs.class ?? '',
    ),
  }))
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy()
  }
  document.body.innerHTML = ''
})

describe('裸链接装饰', () => {
  it('只给 URL 本身加下划线，不带中文尾巴', () => {
    const source = '开了代码（https://github.com/uw-mad-dash/Eva）。行文风格比较AI。'
    const editor = createEditor(source)
    const ranges = urlRanges(editor)

    expect(ranges).toHaveLength(1)
    expect(ranges[0].className).toContain('url-link-text')
    const text = editor.state.doc.textContent.slice(
      ranges[0].from - 1,
      ranges[0].to - 1,
    )
    expect(text).toBe('https://github.com/uw-mad-dash/Eva')
  })

  it('代码块里的 URL 不加装饰', () => {
    const editor = createEditor('```ts\nconst url = "https://example.com/a"\n```\n')
    expect(urlRanges(editor)).toHaveLength(0)
  })

  it('已经是 Markdown 链接的文字不重复装饰', () => {
    const editor = createEditor('见 [Eva](https://github.com/uw-mad-dash/Eva) 这篇。')
    expect(urlRanges(editor)).toHaveLength(0)
  })

  it('在链接前面输入文字后，下划线跟着移动', () => {
    const editor = createEditor('看 https://example.com/a 结束')
    const before = urlRanges(editor)[0]
    editor.view.dispatch(editor.state.tr.insertText('先', 1))
    const after = urlRanges(editor)[0]
    expect(after.from).toBe(before.from + 1)
    expect(after.to).toBe(before.to + 1)
  })
})
