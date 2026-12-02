import { Mark } from '@tiptap/core'
import {
  DEFAULT_HIGHLIGHT_PALETTE,
  HIGHLIGHT_TONES,
  normalizeHexColor,
} from '../core/colors'

export interface HighlightAttrs {
  tone: string | null
  color: string | null
}

export const HIGHLIGHT_PALETTE = DEFAULT_HIGHLIGHT_PALETTE

export function toneToColor(tone: string | null | undefined): string | null {
  if (!tone) return null
  return HIGHLIGHT_TONES.find((item) => item.tone === tone)?.color ?? null
}

export function colorToTone(color: string | null | undefined): string | null {
  if (!color) return null
  const normalized = normalizeHexColor(color)?.toLowerCase()
  return (
    HIGHLIGHT_TONES.find((item) => item.color.toLowerCase() === normalized)?.tone ?? null
  )
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    highlight: {
      /** 给选区涂背景色；tone 走 <mark class="hltr-xxx">，自定义色走 style */
      setHighlight: (attrs: Partial<HighlightAttrs>) => ReturnType
      unsetHighlight: () => ReturnType
    }
  }
}

/**
 * 背景高亮。
 * 兼容读取 Obsidian Highlightr 的 <mark class="hltr-yellow">，输出也优先用它；
 * 自定义颜色退化为 <mark style="background-color: #...">。
 */
export const Highlight = Mark.create({
  name: 'highlight',
  inclusive: true,

  addAttributes() {
    return {
      tone: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const match = /(?:^|\s)hltr-([\w-]+)/.exec(element.className)
          return match?.[1] ?? null
        },
      },
      color: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          normalizeHexColor(element.style.backgroundColor),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'mark' }]
  },

  renderHTML({ mark }: { mark: { attrs: HighlightAttrs } }) {
    const attrs = (mark.attrs ?? {}) as HighlightAttrs
    if (attrs.tone) return ['mark', { class: `hltr-${attrs.tone}` }, 0]
    if (attrs.color) {
      return ['mark', { style: `background-color: ${attrs.color}` }, 0]
    }
    return ['mark', {}, 0]
  },

  addCommands() {
    return {
      setHighlight:
        (attrs: Partial<HighlightAttrs>) =>
        ({ commands }: { commands: { setMark: (name: string, attrs: unknown) => boolean } }) =>
          commands.setMark(this.name, attrs),
      unsetHighlight:
        () =>
        ({ commands }: { commands: { unsetMark: (name: string) => boolean } }) =>
          commands.unsetMark(this.name),
    }
  },

  markdownTokenizer: {
    name: 'highlight',
    level: 'inline',
    start: (src: string) => src.indexOf('<mark'),
    tokenize(src: string, _tokens: unknown, lexer: { inlineTokens: (s: string) => unknown[] }) {
      const match = /^<mark(?:\s+([^>]*))?>([\s\S]*?)<\/mark>/.exec(src)
      if (!match) return undefined
      return {
        type: 'highlight',
        raw: match[0],
        attrText: match[1] ?? '',
        text: match[2],
        tokens: lexer.inlineTokens(match[2]),
      }
    },
  },

  parseMarkdown(token: { attrText?: string; tokens?: unknown[] }, helpers: any) {
    const attrText = token.attrText ?? ''
    const tone = /class="[^"]*hltr-([\w-]+)/.exec(attrText)?.[1] ?? null
    const color = /background-color:\s*([^;"]+)/i.exec(attrText)?.[1] ?? null
    return helpers.applyMark('highlight', helpers.parseInline(token.tokens ?? []), {
      tone,
      color: tone ? null : normalizeHexColor(color),
    })
  },

  renderMarkdown(node: { attrs?: HighlightAttrs }, helpers: any) {
    const attrs = node.attrs ?? { tone: null, color: null }
    const content = helpers.renderChildren(node)
    if (attrs.tone) return `<mark class="hltr-${attrs.tone}">${content}</mark>`
    if (attrs.color) {
      return `<mark style="background-color: ${attrs.color}">${content}</mark>`
    }
    return `<mark>${content}</mark>`
  },
} as any)
