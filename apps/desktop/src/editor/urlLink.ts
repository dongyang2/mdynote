import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findUrls, type UrlMatch } from './urlText'

/**
 * 裸链接的纯装饰：只加蓝色下划线样式，不改文档内容。
 * 用 Decoration 而不是 link mark，保存成 Markdown 时仍然保持纯文本 URL。
 */
export const urlLinkKey = new PluginKey<DecorationSet>('mnoteUrlLinks')

/** 文本节点是不可变的：内容没变的节点可以复用上次的识别结果。 */
const matchCache = new WeakMap<object, UrlMatch[]>()

function matchesFor(node: any): UrlMatch[] {
  const cached = matchCache.get(node)
  if (cached) return cached
  const text: string = node.text ?? ''
  const matches = text.includes('http') ? findUrls(text) : []
  matchCache.set(node, matches)
  return matches
}

function buildDecorations(doc: any): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node: any, pos: number, parent: any) => {
    // 代码块里的 URL 不当作链接
    if (node.type.name === 'codeBlock') return false
    if (!node.isText) return
    if (
      node.marks.some(
        (mark: any) => mark.type.name === 'link' || mark.type.name === 'code',
      )
    ) {
      return
    }
    for (const match of matchesFor(node)) {
      if (match.end <= match.start) continue
      decorations.push(
        Decoration.inline(pos + match.start, pos + match.end, {
          class: 'url-link-text',
        }),
      )
    }
    return true
  })
  return DecorationSet.create(doc, decorations)
}

export const UrlLinks = Extension.create({
  name: 'mnoteUrlLinks',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: urlLinkKey,
        state: {
          init: (_config, state) => buildDecorations(state.doc),
          apply: (transaction, previous) =>
            transaction.docChanged ? buildDecorations(transaction.doc) : previous,
        },
        props: {
          decorations(state) {
            return urlLinkKey.getState(state)
          },
        },
      }),
    ]
  },
})
