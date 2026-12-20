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

/** 找到编辑器外层真正在滚的容器（桌面是 .editor-scroll，手机是窗口 → 返回 null）。 */
function findScrollParent(node: HTMLElement | null): HTMLElement | null {
  let element = node
  while (element && element !== document.body) {
    const style = window.getComputedStyle(element)
    if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1) {
      return element
    }
    element = element.parentElement
  }
  return null
}

/**
 * 把匹配滚到视口约 35% 处。
 *
 * 不能用 element.scrollIntoView：匹配所在的段落可能非常高，滚「整段居中」会把
 * 匹配本身甩出屏幕外（手机上一个 2500px 高的段落，整段居中后匹配跑到视口上方 383px，
 * 用户看到的就变成「搜索了但没跳转/没光标」）。这里用 coordsAtPos 拿匹配自身的坐标。
 */
function scrollMatchIntoView(editor: Editor, from: number): void {
  const coords = editor.view.coordsAtPos(from)
  if (!coords) return
  const scroller = findScrollParent(editor.view.dom)
  if (scroller) {
    const rect = scroller.getBoundingClientRect()
    const target = scroller.scrollTop + (coords.top - rect.top) - scroller.clientHeight * 0.35
    scroller.scrollTop = Math.max(0, target)
  } else {
    const target = window.scrollY + coords.top - window.innerHeight * 0.35
    window.scrollTo(0, Math.max(0, target))
  }
}

export function selectFindMatch(editor: Editor, match: FindMatch): void {
  if (match.kind === 'math') {
    editor.commands.setNodeSelection(match.from)
  } else {
    editor.commands.setTextSelection({ from: match.from, to: match.to })
  }
  editor.commands.scrollIntoView()
  scrollMatchIntoView(editor, match.from)
}

/**
 * 从光标锚点挑下一处匹配：
 * - 向下：取第一个 from >= 光标位置的匹配，没有就绕回第一处；
 * - 向上：取最后一个 to <= 光标位置的匹配，没有就绕回最后一处。
 * 这样“下一个”始终基于当前光标/选区，而不是上一次的搜索结果序号。
 */
export function pickFindMatchIndex(
  matches: Array<Pick<FindMatch, 'from' | 'to'>>,
  anchor: number,
  direction: 1 | -1,
): number {
  if (matches.length === 0) return -1
  if (direction > 0) {
    const next = matches.findIndex((match) => match.from >= anchor)
    return next >= 0 ? next : 0
  }
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    if (matches[index].to <= anchor) return index
  }
  return matches.length - 1
}
