import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { BlockMathNodeView, InlineMathNodeView } from './MathNodeView'

/**
 * 官方数学扩展只负责 KaTeX 渲染和输入规则，@tiptap/markdown 不认识它。
 * 这里补上 Markdown 的 tokenizer / parse / render，让 $...$ 和 $$...$$ 能往返。
 */
const mathNodeViewOptions = {
  // 公式节点里的输入框/预览都在 NodeView 内部。
  // 如果只拦截 input 的事件，不同 WebView 下 mousedown 的目标可能落在包装层，
  // ProseMirror 会先抢焦点，导致鼠标点不进输入框。整块交给 React 处理。
  stopEvent: () => true,
}

export const InlineMathMarkdown = InlineMath.extend({
  leafText: (node: { attrs?: { latex?: string } }) => node.attrs?.latex ?? '',
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathNodeView, mathNodeViewOptions)
  },
  markdownTokenizer: {
    name: 'inlineMath',
    level: 'inline',
    start: (src: string) => src.indexOf('$'),
    tokenize(src: string) {
      const match = /^\$(?!\$)((?:\\.|[^$\\])+?)\$/.exec(src)
      if (!match) return undefined
      return { type: 'inlineMath', raw: match[0], latex: match[1] }
    },
  },
  parseMarkdown(token: { latex?: string }) {
    return { type: 'inlineMath', attrs: { latex: token.latex ?? '' } }
  },
  renderMarkdown(node: { attrs?: { latex?: string } }) {
    return `$${node.attrs?.latex ?? ''}$`
  },
} as any)

export const BlockMathMarkdown = BlockMath.extend({
  leafText: (node: { attrs?: { latex?: string } }) => node.attrs?.latex ?? '',
  addNodeView() {
    return ReactNodeViewRenderer(BlockMathNodeView, mathNodeViewOptions)
  },
  markdownTokenizer: {
    name: 'blockMath',
    level: 'block',
    start: (src: string) => src.indexOf('$$'),
    tokenize(src: string) {
      const match = /^\$\$\s*\n?([\s\S]*?)\n?\s*\$\$/.exec(src)
      if (!match) return undefined
      return { type: 'blockMath', raw: match[0], latex: match[1].trim() }
    },
  },
  parseMarkdown(token: { latex?: string }) {
    return { type: 'blockMath', attrs: { latex: token.latex ?? '' } }
  },
  renderMarkdown(node: { attrs?: { latex?: string } }) {
    return `$$\n${node.attrs?.latex ?? ''}\n$$`
  },
} as any)
