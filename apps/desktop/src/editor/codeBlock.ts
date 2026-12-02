import { createLowlight, common } from 'lowlight'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const codeLowlight = createLowlight(common)

export const CODE_LANGUAGES = codeLowlight
  .listLanguages()
  .slice()
  .sort((a, b) => a.localeCompare(b))

interface Segment {
  text: string
  classes: string[]
}

function collectSegments(node: any, inherited: string[] = []): Segment[] {
  const classes = Array.from(
    new Set([
      ...inherited,
      ...(Array.isArray(node?.properties?.className)
        ? node.properties.className
        : []),
    ]),
  )
  if (node?.type === 'text' && typeof node.value === 'string') {
    return [{ text: node.value, classes }]
  }
  if (!Array.isArray(node?.children)) return []
  return node.children.flatMap((child: any) => collectSegments(child, classes))
}

export const highlightKey = new PluginKey<DecorationSet>('mdynoteCodeHighlight')

/**
 * 每个代码块的词法结果缓存。
 * ProseMirror 的 node 是不可变的：代码块没被改动时，事务里的 node 是同一个对象，
 * 所以按 node 身份缓存可以避免每按一次键就把全文代码块重新高亮一遍。
 */
const segmentCache = new WeakMap<object, Segment[]>()

function segmentsFor(node: any): Segment[] {
  const cached = segmentCache.get(node)
  if (cached) return cached
  const language = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
  let segments: Segment[] = []
  try {
    // 先按声明的语言高亮；别名（ts、py、sh…）也能被 highlight() 解析。
    segments = collectSegments(
      language
        ? codeLowlight.highlight(language, node.textContent)
        : codeLowlight.highlightAuto(node.textContent),
    )
  } catch {
    // 未注册的语言：退回归自动识别，仍失败就保持纯文本
    try {
      segments = collectSegments(codeLowlight.highlightAuto(node.textContent))
    } catch {
      segments = []
    }
  }
  segmentCache.set(node, segments)
  return segments
}

function buildDecorations(doc: any): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node: any, pos: number) => {
    if (node.type.name !== 'codeBlock') return
    let offset = pos + 1
    for (const segment of segmentsFor(node)) {
      const length = segment.text.length
      if (length === 0) continue
      // 没有样式类的纯文本段不需要装饰，跳过以减少每帧的 DOM 节点数。
      if (segment.classes.length > 0) {
        decorations.push(
          Decoration.inline(offset, offset + length, {
            class: segment.classes.join(' '),
          }),
        )
      }
      offset += length
    }
    return false
  })
  return DecorationSet.create(doc, decorations)
}

/** 本次改动是否触及过任何代码块（代码块 node 身份变了就是命中）。 */
function hasNewCodeBlock(doc: any): boolean {
  let changed = false
  doc.descendants((node: any) => {
    if (changed) return false
    if (node.type.name === 'codeBlock' && !segmentCache.has(node)) {
      changed = true
      return false
    }
    return true
  })
  return changed
}

/**
 * CodeBlockLowlight 的默认 NodeView 负责高亮；换成自定义 NodeView 后，
 * 用装饰器在可编辑正文上重新生成 hljs token class。
 */
export const CodeHighlight = Extension.create({
  name: 'mdynoteCodeHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: highlightKey,
        state: {
          init: (_config, state) => buildDecorations(state.doc),
          apply: (transaction, previous) => {
            if (!transaction.docChanged) return previous
            // 代码块之外的地方改动：装饰位置跟着映射即可，不用重新词法分析。
            if (!hasNewCodeBlock(transaction.doc)) {
              return previous.map(transaction.mapping, transaction.doc)
            }
            return buildDecorations(transaction.doc)
          },
        },
        props: {
          decorations(state) {
            return highlightKey.getState(state)
          },
        },
      }),
    ]
  },
})
