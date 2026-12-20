import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from './extensions'
import { toggleHighlightColor, toggleTextColor } from './formatting'

let editor: Editor | null = null
let element: HTMLDivElement | null = null

afterEach(() => {
  editor?.destroy()
  element?.remove()
  editor = null
  element = null
})

function mount(content: string) {
  element = document.createElement('div')
  document.body.appendChild(element)
  editor = new Editor({
    element,
    extensions: createExtensions(),
    content,
  } as never)
  editor.commands.setTextSelection({ from: 1, to: 'hello'.length + 1 })
  return editor
}

describe('高亮开关', () => {
  it('点一次设置，点第二次取消', () => {
    const current = mount('<p>hello</p>')
    toggleHighlightColor(current, '#fff3a3')
    expect(current.getMarkdown()).toContain('<mark class="hltr-yellow">hello</mark>')
    toggleHighlightColor(current, '#fff3a3')
    expect(current.getMarkdown()).not.toContain('<mark')
  })

  it('选区是另一个颜色时改成新颜色，不会误取消', () => {
    const current = mount('<p>hello</p>')
    toggleHighlightColor(current, '#fff3a3')
    toggleHighlightColor(current, '#bde0fe')
    expect(current.getMarkdown()).toContain('<mark class="hltr-blue">hello</mark>')
    expect(current.getMarkdown()).not.toContain('hltr-yellow')
    toggleHighlightColor(current, '#bde0fe')
    expect(current.getMarkdown()).not.toContain('<mark')
  })

  it('自定义色也支持第二次取消', () => {
    const current = mount('<p>hello</p>')
    toggleHighlightColor(current, '#aac2a8')
    expect(current.getMarkdown()).toContain(
      '<mark style="background-color: #aac2a8">hello</mark>',
    )
    toggleHighlightColor(current, '#aac2a8')
    expect(current.getMarkdown()).not.toContain('<mark')
  })
})

describe('字色开关', () => {
  it('点一次设置，点第二次同色取消，并保留字号', () => {
    const current = mount('<p>hello</p>')
    current
      .chain()
      .setTextSelection({ from: 1, to: 6 })
      .setStyledText({ color: '#c0392b', fontSize: '18px' })
      .run()

    toggleTextColor(current, '#c0392b')
    expect(current.getMarkdown()).toContain('<span style="font-size: 18px">hello</span>')
    expect(current.getMarkdown()).not.toContain('color:')

    toggleTextColor(current, '#c0392b')
    expect(current.getMarkdown()).toContain(
      '<span style="color: #c0392b; font-size: 18px">hello</span>',
    )
  })

  it('选区是另一个字色时改成新颜色；没有字色时设置', () => {
    const current = mount('<p>hello</p>')
    toggleTextColor(current, '#c0392b')
    toggleTextColor(current, '#1478bc')
    expect(current.getMarkdown()).toContain(
      '<span style="color: #1478bc">hello</span>',
    )
    expect(current.getMarkdown()).not.toContain('c0392b')
    toggleTextColor(current, '#1478bc')
    expect(current.getMarkdown()).not.toContain('<span')
  })
})
