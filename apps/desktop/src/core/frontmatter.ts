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
