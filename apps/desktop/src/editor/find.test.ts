import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { findInDocument } from './find'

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
