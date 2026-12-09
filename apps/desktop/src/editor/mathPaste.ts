/**
 * 粘贴 LaTeX 公式：把纯文本里的 `$...$`、`\(...\)`、`$$...$$`、`\[...\]`
 * 解析成 inlineMath / blockMath 节点，其余文字保持普通段落。
 *
 * 只在"确实找到公式"时返回结果（否则返回 null，交回 ProseMirror 默认粘贴），
 * 所以普通文本、价格里的 `$` 不会受影响。
 */
import { DOMParser, type ResolvedPos, type Slice } from '@tiptap/pm/model'

type BlockToken = { kind: 'text'; text: string } | { kind: 'block'; latex: string }
type InlineToken = { kind: 'text'; text: string } | { kind: 'inline'; latex: string }

/** 块级公式：`$$...$$` 或 `\[...\]`（可跨行）。 */
function splitBlockMath(text: string): BlockToken[] {
  const tokens: BlockToken[] = []
  const pattern = /\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$/g
  let last = 0
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > last) tokens.push({ kind: 'text', text: text.slice(last, match.index) })
    const latex = (match[1] ?? match[2] ?? '').trim()
    tokens.push({ kind: 'block', latex })
    last = match.index + match[0].length
  }
  if (last < text.length) tokens.push({ kind: 'text', text: text.slice(last) })
  return tokens
}

/** 行内公式：`\(...\)` 或单行 `$...$`（前后不能是空白/美元符号）。 */
function splitInlineMath(line: string): InlineToken[] {
  const tokens: InlineToken[] = []
  const pattern = /\\\(([\s\S]*?)\\\)|(?<![\\$])\$(?!\$)((?:\\.|[^$\\\n])+?)(?<![\\$])\$/g
  let last = 0
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    const latex = (match[1] ?? match[2] ?? '').trim()
    if (!latex) continue
    // `$` 两侧不能有空格：避免把"价格 $5 到 $10"当成公式
    if (match[1] === undefined) {
      const raw = match[2] ?? ''
      if (/^\s/.test(raw) || /\s$/.test(raw)) continue
    }
    if (match.index > last) tokens.push({ kind: 'text', text: line.slice(last, match.index) })
    tokens.push({ kind: 'inline', latex })
    last = match.index + match[0].length
  }
  if (last < line.length) tokens.push({ kind: 'text', text: line.slice(last) })
  return tokens
}

function mathElement(kind: 'inline' | 'block', latex: string): HTMLElement {
  const element = document.createElement(kind === 'inline' ? 'span' : 'div')
  element.setAttribute('data-type', kind === 'inline' ? 'inline-math' : 'block-math')
  element.setAttribute('data-latex', latex)
  return element
}

function buildDom(text: string): HTMLDivElement | null {
  const container = document.createElement('div')
  let found = false
  for (const block of splitBlockMath(text)) {
    if (block.kind === 'block') {
      container.appendChild(mathElement('block', block.latex))
      found = true
      continue
    }
    // 与 ProseMirror 默认纯文本粘贴一致：连续换行折叠，每个非空块一个段落
    for (const chunk of block.text.split(/(?:\r\n?|\n)+/)) {
      const paragraph = document.createElement('p')
      for (const token of splitInlineMath(chunk)) {
        if (token.kind === 'inline') {
          paragraph.appendChild(mathElement('inline', token.latex))
          found = true
        } else if (token.text) {
          paragraph.appendChild(document.createTextNode(token.text))
        }
      }
      if (paragraph.childNodes.length > 0 || chunk.trim() !== '') {
        container.appendChild(paragraph)
      }
    }
  }
  return found ? container : null
}

/** 纯文本粘贴时调用；没有公式返回 null。 */
export function mathPasteSlice(text: string, $context: ResolvedPos): Slice | null {
  if (!text || $context.parent.type.name === 'codeBlock') return null
  const dom = buildDom(text)
  if (!dom) return null
  // parseSlice 返回可插入的 Slice；parse 返回的是整篇 Node，不能直接 replaceSelection
  return DOMParser.fromSchema($context.doc.type.schema).parseSlice(dom)
}
