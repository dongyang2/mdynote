import { marked } from 'marked'
import katex from 'katex'
import type { WorkspaceItem } from './mockWorkspace'

/**
 * 可搜索文件类型。以后要支持 .py，就往这个数组里加一行。
 * 组件/搜索逻辑都从这里取，不要在别处再写死。
 */
export const SEARCHABLE_EXTENSIONS = ['.md', '.markdown', '.txt']

export function isSearchablePath(path: string): boolean {
  const lower = path.toLowerCase()
  return SEARCHABLE_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

function collectFormulas(markdown: string): string[] {
  const blocks = [...markdown.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((match) => match[1])
  const withoutBlocks = markdown.replace(/\$\$[\s\S]*?\$\$/g, ' ')
  const inline = [...withoutBlocks.matchAll(/\$([^$\n]*)\$/g)].map((match) => match[1])
  return [...blocks, ...inline].map((formula) => formula.trim()).filter(Boolean)
}

function formulaVisibleText(latex: string): string {
  try {
    const html = katex.renderToString(latex, {
      output: 'mathml',
      throwOnError: false,
    })
    const document = new DOMParser().parseFromString(html, 'text/html')
    return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim()
  } catch {
    return ''
  }
}

/**
 * 把 Markdown 变成可搜索的“渲染后文字”：
 * - 不匹配 **、#、[]() 这类 Markdown 标记
 * - 公式保留内部 LaTeX + KaTeX 渲染后的字符，但去掉 $ 分隔符
 *   所以搜 \forall / forall / ∀ 能命中，搜 $ 不会命中
 */
export function renderedPlainText(markdown: string): string {
  const cached = plainTextCache.get(markdown)
  if (cached !== undefined) return cached

  const formulas = collectFormulas(markdown)
  const withoutMath = markdown
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$\n]*\$/g, ' ')

  const html = marked.parse(withoutMath, { async: false, gfm: true }) as string
  const document = new DOMParser().parseFromString(html, 'text/html')
  const rendered = (document.body.textContent ?? '').replace(/\s+/g, ' ').trim()
  const mathText = formulas
    .map((latex) => `${latex} ${formulaVisibleText(latex)}`)
    .join(' ')

  const result = `${rendered} ${mathText}`.replace(/\s+/g, ' ').trim()
  if (plainTextCache.size > PLAIN_TEXT_CACHE_LIMIT) plainTextCache.clear()
  plainTextCache.set(markdown, result)
  return result
}

export interface SearchHit {
  path: string
  title: string
  snippet: string
  match: 'title' | 'content'
}

// 大量笔记时，每次按键都重新 parse Markdown/KaTeX 会直接卡住主线程。
// 正文是不可变字符串，按正文缓存渲染后的搜索文本。
const plainTextCache = new Map<string, string>()
const PLAIN_TEXT_CACHE_LIMIT = 800

function makeSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 36)
  const end = Math.min(text.length, index + length + 56)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

export function searchWorkspace(
  items: WorkspaceItem[],
  getBody: (path: string) => string,
  rawQuery: string,
  limit = 40,
  getSearchText?: (path: string) => string | undefined,
): SearchHit[] {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return []

  const hits: SearchHit[] = []
  for (const item of items) {
    if (item.kind !== 'note' || !isSearchablePath(item.path)) continue

    if (item.title.toLowerCase().includes(query)) {
      hits.push({
        path: item.path,
        title: item.title,
        snippet: item.title,
        match: 'title',
      })
      if (hits.length >= limit) break
      continue
    }

    const prepared = getSearchText?.(item.path)
    let text = prepared ?? ''
    if (prepared === undefined) {
      const body = getBody(item.path) ?? ''
      if (!body.trim()) continue
      try {
        text = item.path.toLowerCase().endsWith('.txt')
          ? body.replace(/\s+/g, ' ').trim()
          : renderedPlainText(body)
      } catch {
        // 单个文件解析失败不应该让整个搜索/界面崩掉。
        text = body.replace(/[#*_`>$[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
      }
    }
    const index = text.toLowerCase().indexOf(query)
    if (index >= 0) {
      hits.push({
        path: item.path,
        title: item.title,
        snippet: makeSnippet(text, index, query.length),
        match: 'content',
      })
      if (hits.length >= limit) break
    }
  }
  return hits
}
