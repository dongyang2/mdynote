import type { Editor } from '@tiptap/core'

export interface FindMatch {
  from: number
  to: number
  kind: 'text' | 'math'
  preview: string
}

/**
 * 文件内搜索：直接遍历 ProseMirror 文本节点和公式节点。
 * - 普通文字只取渲染后的 text，不会命中 ** / # 等 Markdown 标记
 * - 公式节点取 latex 属性，所以能搜 \forall，但不会命中 $ 分隔符
 */
export function findInDocument(
  editor: Editor,
  query: string,
  caseSensitive = false,
): FindMatch[] {
  const raw = query.trim()
  if (!raw) return []

  const needle = caseSensitive ? raw : raw.toLowerCase()
  const matches: FindMatch[] = []

  editor.state.doc.descendants((node, position) => {
    if (node.isText && node.text) {
      const text = node.text
      const haystack = caseSensitive ? text : text.toLowerCase()
      let index = haystack.indexOf(needle)
      while (index >= 0) {
        matches.push({
          from: position + index,
          to: position + index + raw.length,
          kind: 'text',
          preview: text.slice(Math.max(0, index - 24), index + raw.length + 40),
        })
        index = haystack.indexOf(needle, index + Math.max(1, needle.length))
      }
      return
    }

    if (node.type.name === 'inlineMath' || node.type.name === 'blockMath') {
      const latex = String(node.attrs.latex ?? '')
      const haystack = caseSensitive ? latex : latex.toLowerCase()
      if (haystack.includes(needle)) {
        matches.push({
          from: position,
          to: position + node.nodeSize,
          kind: 'math',
          preview: latex,
        })
      }
    }
  })

  return matches
}

export function selectFindMatch(editor: Editor, match: FindMatch): void {
  if (match.kind === 'math') {
    editor.commands.setNodeSelection(match.from)
  } else {
    editor.commands.setTextSelection({ from: match.from, to: match.to })
  }
  editor.commands.scrollIntoView()

  const domAt = editor.view.domAtPos(match.from)
  const element =
    domAt.node.nodeType === 3
      ? domAt.node.parentElement
      : (domAt.node as HTMLElement | null)
  element?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
