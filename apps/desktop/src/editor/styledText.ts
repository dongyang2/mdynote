import { Mark, mergeAttributes } from '@tiptap/core'
import { normalizeHexColor } from '../core/colors'

export interface StyledTextAttrs {
  color: string | null
  fontSize: string | null
  /** 旧式 <font>；渲染兼容，写回时保留原标签 */
  legacyFont?: boolean
  /** 被 HTML 转义过的旧标签，如 &lt;font ...&gt;；写回时保持转义 */
  legacyEscaped?: boolean
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    styledText: {
      /** 给选区（或后续输入）设置颜色/字号；传 null 表示清除该项 */
      setStyledText: (attrs: Partial<StyledTextAttrs>) => ReturnType
      unsetStyledText: () => ReturnType
    }
  }
}

export const normalizeColor = normalizeHexColor

/** 18 / "18" / "18px" / "13.5pt" -> "18px"（只做最常见归一） */
export function normalizeFontSize(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined || input === '') return null
  if (typeof input === 'number') return `${input}px`
  const value = input.trim().toLowerCase()
  const match = /^(\d+(?:\.\d+)?)\s*(px|pt)?$/.exec(value)
  if (!match) return input.trim()
  const amount = Number(match[1])
  if (match[2] === 'pt') return `${Math.round(amount * (4 / 3))}px`
  return `${amount}px`
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

/**
 * 一个 mark 同时承载颜色和字号。
 * 不用 TextStyle + Color + FontSize 是为了避免“设颜色把字号覆盖掉”的合并问题，
 * 并且可以在 Markdown 序列化时精确输出一个 <span style="...">。
 */
export const StyledText = Mark.create({
  name: 'styledText',
  inclusive: true,

  addOptions() {
    return { HTMLAttributes: {} }
  },

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          normalizeColor(element.style.color || element.getAttribute('color')),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.color ? { style: `color: ${attributes.color}` } : {},
      },
      fontSize: {
        default: null,
        parseHTML: (element: HTMLElement) => normalizeFontSize(element.style.fontSize),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
      },
      legacyFont: {
        default: false,
        parseHTML: (element: HTMLElement) => element.tagName.toLowerCase() === 'font',
        renderHTML: () => ({}),
      },
      legacyEscaped: {
        default: false,
        parseHTML: () => false,
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [
      { tag: 'span[style]' },
      { tag: 'font[style]' },
      { tag: 'font[color]' },
    ]
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  },

  addCommands() {
    return {
      setStyledText:
        (attrs: Partial<StyledTextAttrs>) =>
        ({ commands }: { commands: { setMark: (name: string, attrs: unknown) => boolean } }) =>
          commands.setMark(this.name, attrs),
      unsetStyledText:
        () =>
        ({ commands }: { commands: { unsetMark: (name: string) => boolean } }) =>
          commands.unsetMark(this.name),
    }
  },

  // ---- Markdown 往返：由 @tiptap/markdown 调用 ----
  // 这些字段在 Beta 包里还没有完整的 TS 类型，因此整体 as any 交给 create。
  markdownTokenizer: {
    name: 'styledText',
    level: 'inline',
    start: (src: string) => {
      const positions = [
        src.indexOf('<span'),
        src.indexOf('<font'),
        src.indexOf('&lt;span'),
        src.indexOf('&lt;font'),
      ].filter((position) => position >= 0)
      return positions.length > 0 ? Math.min(...positions) : -1
    },
    tokenize(src: string, _tokens: unknown, lexer: { inlineTokens: (s: string) => unknown[] }) {
      const direct = /^<(span|font)\s+([^>]*)>([\s\S]*?)<\/\1>/i.exec(src)
      const escaped = /^&lt;(span|font)\s+([\s\S]*?)&gt;([\s\S]*?)&lt;\/\1&gt;/i.exec(src)
      const match = direct ?? escaped
      if (!match) return undefined
      const attributes = decodeHtmlEntities(match[2])
      const styleMatch = /style\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attributes)
      const colorMatch = /color\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attributes)
      return {
        type: 'styledText',
        raw: match[0],
        styleText: styleMatch?.[2] ?? styleMatch?.[3] ?? '',
        colorAttr: colorMatch?.[2] ?? colorMatch?.[3] ?? '',
        tag: match[1].toLowerCase(),
        escaped: !direct && Boolean(escaped),
        text: match[3],
        tokens: lexer.inlineTokens(match[3]),
      }
    },
  },

  parseMarkdown(
    token: {
      styleText?: string
      colorAttr?: string
      tag?: string
      escaped?: boolean
      tokens?: unknown[]
    },
    helpers: any,
  ) {
    const styleText = token.styleText ?? ''
    const color =
      /color:\s*([^;]+)/i.exec(styleText)?.[1] ??
      token.colorAttr ??
      null
    const fontSize = /font-size:\s*([^;]+)/i.exec(styleText)?.[1] ?? null
    return helpers.applyMark('styledText', helpers.parseInline(token.tokens ?? []), {
      color: normalizeColor(color),
      fontSize: normalizeFontSize(fontSize),
      legacyFont: token.tag === 'font',
      legacyEscaped: token.escaped === true,
    })
  },

  renderMarkdown(node: { attrs?: StyledTextAttrs }, helpers: any) {
    const attrs = node.attrs ?? { color: null, fontSize: null }
    const style = [
      attrs.color ? `color: ${attrs.color}` : '',
      attrs.fontSize ? `font-size: ${attrs.fontSize}` : '',
    ]
      .filter(Boolean)
      .join('; ')
    const content = helpers.renderChildren(node)
    if (!style) return content
    // 自己的颜色/高亮仍用标准 span；导入的旧 <font> 保留原标签，避免改别人的格式。
    const tag = attrs.legacyFont ? 'font' : 'span'
    if (attrs.legacyEscaped) {
      return `&lt;${tag} style="${style}"&gt;${content}&lt;/${tag}&gt;`
    }
    return `<${tag} style="${style}">${content}</${tag}>`
  },
} as any)
