import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { findInDocument, pickFindMatchIndex } from './find'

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
  while (editors.length > 0) editors.pop()!.destroy()
  document.body.innerHTML = ''
})

describe('findInDocument', () => {
  it('finds text and formula latex without markdown delimiters', () => {
    const editor = createEditor(
      String.raw`hello **world** 公式 $\forall i \in I$ 结尾`,
    )
    expect(findInDocument(editor, 'world')).toHaveLength(1)
    expect(findInDocument(editor, 'forall')).toHaveLength(1)
    expect(findInDocument(editor, '\\forall')).toHaveLength(1)
    expect(findInDocument(editor, '$')).toHaveLength(0)

    const matches = findInDocument(editor, 'world')
    editor.commands.setSearchHighlights(matches, 0)
    expect(editor.view.dom.querySelectorAll('.search-hit').length).toBe(1)
    editor.commands.clearSearchHighlights()
    expect(editor.view.dom.querySelectorAll('.search-hit').length).toBe(0)
  })
})

describe('pickFindMatchIndex', () => {
  const matches = [
    { from: 10, to: 13 },
    { from: 20, to: 23 },
  ]

  it('向下从光标位置找下一处，找不到就绕回第一处', () => {
    expect(pickFindMatchIndex(matches, 0, 1)).toBe(0)
    expect(pickFindMatchIndex(matches, 10, 1)).toBe(0)
    expect(pickFindMatchIndex(matches, 11, 1)).toBe(1)
    expect(pickFindMatchIndex(matches, 25, 1)).toBe(0)
  })

  it('向上从光标位置找上一处，找不到就绕回最后一处', () => {
    expect(pickFindMatchIndex(matches, 30, -1)).toBe(1)
    expect(pickFindMatchIndex(matches, 23, -1)).toBe(1)
    expect(pickFindMatchIndex(matches, 13, -1)).toBe(0)
    expect(pickFindMatchIndex(matches, 10, -1)).toBe(1)
  })

  it('没有匹配时返回 -1', () => {
    expect(pickFindMatchIndex([], 0, 1)).toBe(-1)
    expect(pickFindMatchIndex([], 0, -1)).toBe(-1)
  })
})
