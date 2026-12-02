import { mergeAttributes, Node } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { InlineCodeView } from './InlineCodeView'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inlineCode: {
      toggleInlineCode: () => ReturnType
    }
  }
}

function shortestUnusedBacktickRun(text: string): number {
  const runs = new Set((text.match(/`+/g) ?? []).map((run) => run.length))
  let length = 1
  while (runs.has(length)) length += 1
  return length
}

/**
 * 行内代码是 inline 原子节点（不是 mark，也不是可编辑内容的节点）。
 *
 * 为什么不用 mark：mark 没有自己的边界，光标永远停在框外。
 * 为什么不用「内容可编辑的 inline 节点」：Chrome + ProseMirror 会把框外的光标同步回框内末尾，
 * 导致「在框后输入」时文字被吞进框里（已实测）。
 * 原子节点只有前后两个位置，边界明确；内容存在 attrs.text 里，由 NodeView 就地编辑。
 */
export const InlineCode = Node.create({
  name: 'inlineCode',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  code: true,

  addAttributes() {
    return {
      text: {
        default: '',
        parseHTML: (element: HTMLElement) => element.textContent ?? '',
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'code',
        // 代码块里的 <code> 属于 pre，不当作行内代码
        getAttrs: (element: HTMLElement) => (element.closest('pre') ? false : null),
      },
    ]
  },

  renderHTML({ node }) {
    const text = String(node.attrs.text ?? '')
    return [
      'code',
      mergeAttributes({ class: 'inline-code' }, { 'data-text': text }),
      text,
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineCodeView, {
      attrs: { text: 'text' },
      // 框内的点击/输入全部交给 React 处理，ProseMirror 不要抢焦点
      stopEvent: () => true,
    })
  },

  markdownTokenName: 'codespan',

  parseMarkdown(token: { text?: string }) {
    return { type: 'inlineCode', attrs: { text: token?.text ?? '' } }
  },

  // 类型来自 @tiptap/markdown 的内部约定，这里用 any 保持签名兼容
  renderMarkdown(node: any) {
    const text = String(node?.attrs?.text ?? '')
    if (!text) return ''
    const fence = '`'.repeat(shortestUnusedBacktickRun(text))
    const padding = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
    return `${fence}${padding}${text}${padding}${fence}`
  },

  addCommands() {
    return {
      toggleInlineCode:
        () =>
        ({ state, dispatch }) => {
          const { schema, selection } = state
          const type = schema.nodes.inlineCode
          if (!type) return false

          // 1) 选中的是整个行内代码 → 拆回纯文本
          if (selection instanceof NodeSelection && selection.node.type === type) {
            if (dispatch) {
              const text = String(selection.node.attrs.text ?? '')
              const tr = state.tr.replaceWith(
                selection.from,
                selection.to,
                text ? [schema.text(text)] : [],
              )
              dispatch(tr.scrollIntoView())
            }
            return true
          }

          // 2) 空选区 → 插入一个空框（NodeView 会直接进入编辑态）
          if (selection.empty) {
            if (dispatch) {
              const node = type.create({ text: '' })
              const tr = state.tr.replaceSelectionWith(node)
              tr.setSelection(
                TextSelection.create(tr.doc, Math.min(tr.selection.from, tr.doc.content.size)),
              )
              dispatch(tr.scrollIntoView())
            }
            return true
          }

          // 3) 选中文字 → 包成一个行内代码节点
          if (!selection.$from.sameParent(selection.$to)) return false
          if (dispatch) {
            const text = state.doc.textBetween(selection.from, selection.to, '\n', '\n')
            const node = type.create({ text })
            dispatch(state.tr.replaceWith(selection.from, selection.to, node).scrollIntoView())
          }
          return true
        },
    }
  },
})
