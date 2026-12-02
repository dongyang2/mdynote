import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions, type EditorImageHooks } from '../editor/extensions'

const editors: Editor[] = []

function createEditor(content: string, hooks?: EditorImageHooks): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(hooks),
    content,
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

describe('Markdown round-trip', () => {
  it('保留内联 span 的颜色与字号', () => {
    const source =
      '普通 **加粗** 和 <span style="color: #c0392b; font-size: 18px">红色 18px</span>。'
    const editor = createEditor(source)
    const markdown = editor.getMarkdown()

    expect(markdown).toMatch(/color:\s*#c0392b/i)
    expect(markdown).toMatch(/font-size:\s*18px/i)

    const reopened = createEditor(markdown)
    const again = reopened.getMarkdown()

    expect(again).toMatch(/color:\s*#c0392b/i)
    expect(again).toMatch(/font-size:\s*18px/i)
    expect(again).toContain('加粗')
  })

  it('用命令设置颜色和字号后能同时输出', () => {
    const editor = createEditor('一段普通文字')
    editor.commands.selectAll()
    editor.commands.setStyledText({ color: '#2980b9', fontSize: '20px' })

    const markdown = editor.getMarkdown()

    expect(markdown).toContain('color: #2980b9')
    expect(markdown).toContain('font-size: 20px')
  })

  it('保留 <mark class="hltr-yellow"> 高亮', () => {
    const source = '这是 <mark class="hltr-yellow">黄色</mark> 高亮。'
    const editor = createEditor(source)
    const markdown = editor.getMarkdown()
    expect(markdown).toContain('<mark class="hltr-yellow">黄色</mark>')

    const reopened = createEditor(markdown)
    expect(reopened.getMarkdown()).toContain('hltr-yellow')
  })

  it('用命令设置预设高亮色', () => {
    const editor = createEditor('一段文字')
    editor.commands.selectAll()
    editor.commands.setHighlight({ tone: 'green', color: null })
    expect(editor.getMarkdown()).toContain('<mark class="hltr-green">一段文字</mark>')
  })

  it('用命令设置自定义高亮色', () => {
    const editor = createEditor('一段文字')
    editor.commands.selectAll()
    editor.commands.setHighlight({ tone: null, color: '#ffd6a5' })
    expect(editor.getMarkdown()).toContain(
      '<mark style="background-color: #ffd6a5">一段文字</mark>',
    )
  })

  it('setContent 切换笔记时按 Markdown 解析', () => {
    const editor = createEditor('# 第一篇')
    editor.commands.setContent(
      '# 第二篇\n\n<span style="color: #27ae60">绿色</span>\n',
      { contentType: 'markdown' } as never,
    )

    expect(editor.getText()).toContain('第二篇')
    expect(editor.getMarkdown()).toContain('color: #27ae60')
  })

  it('表格命令能加行加列', () => {
    const source = '| A | B |\n| --- | --- |\n| 1 | 2 |\n'
    const editor = createEditor(source)

    let cellPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (
        cellPos < 0 &&
        (node.type.name === 'tableCell' || node.type.name === 'tableHeader')
      ) {
        cellPos = pos
      }
      return true
    })
    expect(cellPos).toBeGreaterThan(-1)

    editor.commands.setTextSelection(cellPos + 1)
    editor.commands.addRowAfter()
    editor.commands.addColumnAfter()

    const table = editor.getJSON().content?.find((node) => node.type === 'table') as
      | { content?: Array<{ content?: unknown[] }> }
      | undefined
    expect(table?.content?.length).toBe(3)
    expect(table?.content?.[0]?.content?.length).toBe(3)
  })

  it('可以插入空的公式节点，供正文内编辑', () => {
    const editor = createEditor('abc')
    editor.commands.setTextSelection(2)
    editor.commands.insertContent({ type: 'inlineMath', attrs: { latex: '' } })
    let inline = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'inlineMath') inline += 1
    })
    expect(inline).toBe(1)

    editor.commands.insertContent({ type: 'blockMath', attrs: { latex: '' } })
    let block = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'blockMath') block += 1
    })
    expect(block).toBe(1)
  })

  it('兼容旧式 font 颜色标签并转成 span', () => {
    const editor = createEditor(
      '<font style="color:#A58F04;">3.modify grub to getting in ubuntu fast</font>',
    )
    const markdown = editor.getMarkdown()
    expect(markdown).toContain('3.modify grub to getting in ubuntu fast')
    expect(markdown.toLowerCase()).toContain('#a58f04')
    expect(markdown).toContain('<font')
  })

  it('兼容被 HTML 转义的 font 颜色标签', () => {
    const editor = createEditor(
      '&lt;font style="color:rgb(44, 44, 54);"&gt;删除从光标位置到行尾的所有内容。&lt;/font&gt;',
    )
    const markdown = editor.getMarkdown()
    expect(markdown).toContain('删除从光标位置到行尾的所有内容。')
    expect(markdown).toContain('&lt;font')
    expect(markdown).toContain('#2c2c36')
    expect(editor.view.dom.querySelector('span[style*="color"]')).not.toBeNull()
  })

  it('行内与块级 LaTeX 公式能往返', () => {
    const source = String.raw`行内 $\forall i \in I$ 和块：

$$
\displaystyle a = \sum_{i\in T} i
$$`
    const editor = createEditor(source)
    const markdown = editor.getMarkdown()

    expect(markdown).toContain(String.raw`$\forall i \in I$`)
    expect(markdown).toContain(String.raw`\displaystyle a = \sum_{i\in T} i`)

    const reopened = createEditor(markdown)
    const again = reopened.getMarkdown()
    expect(again).toContain(String.raw`$\forall i \in I$`)
    expect(again).toContain(String.raw`\displaystyle a = \sum_{i\in T} i`)
  })

  it('行内代码能往返', () => {
    const source = '浏览器打开 `http://127.0.0.1:3081/?token=xxxx` 就可以了'
    const editor = createEditor(source)
    const markdown = editor.getMarkdown()

    expect(markdown).toContain('`http://127.0.0.1:3081/?token=xxxx`')

    const reopened = createEditor(markdown)
    expect(reopened.getMarkdown()).toContain(
      '`http://127.0.0.1:3081/?token=xxxx`',
    )
  })

  it('toggleInlineCode 把选中文字变成行内代码', () => {
    const editor = createEditor('打开 http://x 就可以了')
    const text = editor.state.doc.textContent
    const start = text.indexOf('http://x')
    const from = start + 1
    editor.commands.setTextSelection({ from, to: from + 'http://x'.length })
    editor.commands.toggleInlineCode()

    expect(editor.getMarkdown()).toContain('`http://x`')
    let hasInlineCode = false
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'inlineCode') hasInlineCode = true
    })
    expect(hasInlineCode).toBe(true)
  })

  it('GFM 表格与围栏代码块能往返', () => {
    const source = [
      '## 标题',
      '',
      '```ts',
      'const answer = 42',
      '```',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
    ].join('\n')

    const editor = createEditor(source)
    const markdown = editor.getMarkdown()

    expect(markdown).toContain('```ts')
    expect(markdown).toContain('const answer = 42')
    expect(markdown).toContain('| A')
  })

  it('图片节点带文件名，供悬浮显示', () => {
    const editor = createEditor('![截图](../../.img/2026/Chimera表1.png)')
    const node = editor.view.dom.querySelector('.image-node')
    expect(node?.getAttribute('data-filename')).toBe('Chimera表1.png')
    expect(editor.view.dom.querySelector('.image-node-filename')?.textContent).toBe(
      'Chimera表1.png',
    )
  })

  it('图片保存相对 .img 路径，渲染时再换成可加载 URL', () => {
    const source = '![截图](../../.img/2026/20261129101421.png)'
    const editor = createEditor(source, {
      resolveImageSrc: (src) => `asset://localhost/${src}`,
    })

    expect(editor.view.dom.querySelector('img')?.getAttribute('src')).toBe(
      'asset://localhost/../../.img/2026/20261129101421.png',
    )
    expect(editor.getMarkdown()).toContain('../../.img/2026/20261129101421.png')
  })
})
