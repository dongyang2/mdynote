import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { createExtensions } from './extensions'
import { loadMarkdownContent } from './content'

const editors: Editor[] = []

function createEditor(markdown = ''): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(),
    content: '',
    contentType: 'markdown',
  } as never)
  editors.push(editor)
  if (markdown) loadMarkdownContent(editor, markdown)
  return editor
}

function inlineCodeNodes(editor: Editor) {
  const found: Array<{ pos: number; size: number; text: string }> = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'inlineCode') {
      found.push({ pos, size: node.nodeSize, text: String(node.attrs.text ?? '') })
    }
  })
  return found
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy()
  }
  document.body.innerHTML = ''
})

describe('行内代码节点', () => {
  it('Markdown 的 `code` 解析成原子节点并能原样写回', () => {
    const editor = createEditor('打开 `http://x` 即可')
    const nodes = inlineCodeNodes(editor)
    expect(nodes).toHaveLength(1)
    expect(nodes[0].text).toBe('http://x')
    // 原子节点只占一个位置，光标只能在框前/框后，不会进到框里
    expect(nodes[0].size).toBe(1)
    expect(editor.getMarkdown()).toContain('`http://x`')
  })

  it('空选区新建时插入空节点', () => {
    const editor = createEditor('前文')
    editor.commands.setTextSelection(3)
    editor.commands.toggleInlineCode()

    const nodes = inlineCodeNodes(editor)
    expect(nodes).toHaveLength(1)
    expect(nodes[0].text).toBe('')
    // 空框不会写进 Markdown
    expect(editor.getMarkdown().trim()).toBe('前文')
  })

  it('选中文字包成节点，选中节点再点一次拆回纯文本', () => {
    const editor = createEditor('打开 http://x 就可以了')
    const text = editor.state.doc.textContent
    const from = text.indexOf('http://x') + 1
    editor.commands.setTextSelection({ from, to: from + 'http://x'.length })
    editor.commands.toggleInlineCode()

    const nodes = inlineCodeNodes(editor)
    expect(nodes[0].text).toBe('http://x')
    expect(editor.getMarkdown()).toContain('`http://x`')

    editor.commands.setNodeSelection(nodes[0].pos)
    editor.commands.toggleInlineCode()
    expect(inlineCodeNodes(editor)).toHaveLength(0)
    expect(editor.getMarkdown()).toContain('打开 http://x 就可以了')
  })

  it('框后输入的文字留在框外', () => {
    const editor = createEditor('看 `code`后文')
    const [node] = inlineCodeNodes(editor)
    // 框后位置 = 节点起点 + 1
    editor.commands.setTextSelection(node.pos + node.size)
    editor.view.dispatch(editor.state.tr.insertText('X'))

    const [updated] = inlineCodeNodes(editor)
    expect(updated.text).toBe('code')
    expect(editor.getMarkdown()).toContain('`code`X后文')
  })

  it('内容里有反引号时用更长的围栏', () => {
    const editor = createEditor('文本 ``a`b`` 结束')
    expect(inlineCodeNodes(editor)[0]?.text).toBe('a`b')
    const markdown = editor.getMarkdown()
    expect(markdown).toContain('``a`b``')
    const reopened = createEditor(markdown)
    expect(inlineCodeNodes(reopened)[0]?.text).toBe('a`b')
  })

  it('选中的是节点时能拿到 NodeSelection', () => {
    const editor = createEditor('看 `code`后文')
    const [node] = inlineCodeNodes(editor)
    editor.commands.setNodeSelection(node.pos)
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
  })
})
