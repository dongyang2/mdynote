import YAML from 'yaml'

export interface ParsedFrontmatter {
  data: Record<string, unknown>
  body: string
  hasFrontmatter: boolean
}

/**
 * 只认文件开头的 `---` 块。
 * 未知字段原样保留在 data 里，写回时一起输出（注释会丢，正式版换 Document API）。
 */
export function splitFrontmatter(text: string): ParsedFrontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n){1,2}/.exec(text)
  if (!match) return { data: {}, body: text, hasFrontmatter: false }

  const parsed = YAML.parse(match[1])
  if (parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
    throw new Error('frontmatter 必须是 YAML 对象')
  }
  return {
    data: (parsed ?? {}) as Record<string, unknown>,
    body: text.slice(match[0].length),
    hasFrontmatter: true,
  }
}

export function joinFrontmatter(data: Record<string, unknown>, body: string): string {
  const keys = Object.keys(data)
  if (keys.length === 0) return body
  const yaml = YAML.stringify(data, { lineWidth: 0 }).trimEnd()
  return `---\n${yaml}\n---\n\n${body}`
}

/**
 * 在 Markdown 文件的 frontmatter 里补一个 id，保留已有 YAML 字段/注释。
 * 已有 id 时原样返回，避免覆盖用户手写的稳定标识。
 */
export function withFrontmatterId(text: string, id: string, replace = false): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const source = bom ? text.slice(1) : text
  const match = /^---\r?\n([\s\S]*?)\r?\n---((?:\r?\n){1,2})/.exec(source)
  if (!match) {
    return `${bom}---\nid: ${id}\n---\n\n${source}`
  }
  try {
    const document = YAML.parseDocument(match[1])
    if (document.has('id') && !replace) return text
    document.set('id', id)
    const yaml = document.toString({ lineWidth: 0 }).trimEnd()
    return `${bom}---\n${yaml}\n---${match[2]}${source.slice(match[0].length)}`
  } catch {
    return text
  }
}

/**
 * 在 Markdown frontmatter 里写入/更新顶层 modified 时间。
 * 只改这一行，保留其他字段、顺序、注释和换行风格。
 */
export function withFrontmatterModified(text: string, modified: string): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const source = bom ? text.slice(1) : text
  const value = YAML.stringify(modified, { lineWidth: 0 }).trim()
  const match = /^---(\r?\n)([\s\S]*?)(?:\r?\n)?---((?:\r?\n){1,2}|$)/.exec(source)
  if (!match) {
    // 已有但损坏/未闭合的 frontmatter 不追加第二块，避免破坏原文件。
    if (/^---(?:\r?\n|$)/.test(source)) return text
    return `${bom}---\nmodified: ${value}\n---\n\n${source}`
  }
  const eol = match[1]
  const header = match[2]
  const after = match[3]
  try {
    const parsed = header.trim() ? YAML.parse(header) : {}
    if (parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) return text
  } catch {
    return text
  }
  const lines = header ? header.split(/\r?\n/) : []
  let replaced = false
  const next: string[] = []
  for (const line of lines) {
    if (/^['"]?modified['"]?\s*:/.test(line)) {
      if (!replaced) {
        next.push(`modified: ${value}`)
        replaced = true
      }
      continue
    }
    next.push(line)
  }
  if (!replaced) next.push(`modified: ${value}`)
  return `${bom}---${eol}${next.join(eol)}${eol}---${after}${source.slice(match[0].length)}`
}
