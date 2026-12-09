import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { mathPasteSlice } from './mathPaste'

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

function collect(editor: Editor) {
  const result: { inline: string[]; block: string[]; text: string } = { inline: [], block: [], text: '' }
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'inlineMath') result.inline.push(String(node.attrs.latex))
    if (node.type.name === 'blockMath') result.block.push(String(node.attrs.latex))
  })
  result.text = editor.state.doc.textContent
  return result
}

afterEach(() => {
  while (editors.length > 0) editors.pop()!.destroy()
  document.body.innerHTML = ''
})

describe('粘贴 LaTeX', () => {
  it('$...$ 变成行内公式，两边文字保留', () => {
    const editor = make('原文')
    const slice = mathPasteSlice('前面 $a^2+b^2=c^2$ 后面', editor.state.doc.resolve(1))
    expect(slice).not.toBeNull()
    editor.view.dispatch(editor.state.tr.replaceSelection(slice!))
    const result = collect(editor)
    expect(result.inline).toEqual(['a^2+b^2=c^2'])
    expect(result.text).toContain('前面')
    expect(result.text).toContain('后面')
  })

  it('$$...$$ 和 \\[...\\] 变成块级公式', () => {
    const editor = make('')
    const slice = mathPasteSlice('$$\n\\int_0^1 x dx\n$$', editor.state.doc.resolve(1))
    expect(slice).not.toBeNull()
    editor.view.dispatch(editor.state.tr.replaceSelection(slice!))
    expect(collect(editor).block).toEqual(['\\int_0^1 x dx'])

    const editor2 = make('')
    const slice2 = mathPasteSlice('\\[ E=mc^2 \\]', editor2.state.doc.resolve(1))
    editor2.view.dispatch(editor2.state.tr.replaceSelection(slice2!))
    expect(collect(editor2).block).toEqual(['E=mc^2'])
  })

  it('\\(...\\) 变成行内公式', () => {
    const editor = make('')
    const slice = mathPasteSlice('看这个 \\(x+y\\) 公式', editor.state.doc.resolve(1))
    editor.view.dispatch(editor.state.tr.replaceSelection(slice!))
    expect(collect(editor).inline).toEqual(['x+y'])
  })

  it('普通文本和价格里的 $ 不受影响', () => {
    const editor = make('')
    expect(mathPasteSlice('价格 $5 到 $10 之间', editor.state.doc.resolve(1))).toBeNull()
    expect(mathPasteSlice('没有公式的普通文本', editor.state.doc.resolve(1))).toBeNull()
  })

  it('代码块里不解析', () => {
    const editor = make('```\ncode\n```')
    let codePos = 1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') codePos = pos + 1
    })
    expect(mathPasteSlice('$x$', editor.state.doc.resolve(codePos))).toBeNull()
  })
})
