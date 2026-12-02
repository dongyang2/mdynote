/** 文本里的裸链接识别：只认 http/https，并在中文/全角标点处截断。 */

export interface UrlMatch {
  url: string
  start: number
  end: number
}

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi

/**
 * 中文、日文、韩文和全角标点会把链接直接截断。
 * 例如 `（https://github.com/uw-mad-dash/Eva）。行文` 里的 `）。行文` 不属于链接。
 */
const CJK_OR_FULLWIDTH = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/

function countChar(value: string, char: string): number {
  let total = 0
  for (const item of value) {
    if (item === char) total += 1
  }
  return total
}

/** 去掉句尾的英文标点和不成对的右括号。 */
export function trimUrl(raw: string): string {
  let url = raw
  const cut = url.search(CJK_OR_FULLWIDTH)
  if (cut >= 0) url = url.slice(0, cut)

  for (;;) {
    const before = url
    url = url.replace(/[.,;:!?'"]+$/, '')
    // 英文括号常出现在句子外层：只有左括号比右括号多时，才把右括号当作链接内容
    if (url.endsWith(')') && countChar(url, '(') < countChar(url, ')')) url = url.slice(0, -1)
    if (url.endsWith(']') && countChar(url, '[') < countChar(url, ']')) url = url.slice(0, -1)
    if (url.endsWith('}') && countChar(url, '{') < countChar(url, '}')) url = url.slice(0, -1)
    if (url === before) break
  }
  return url
}

/** 是否是能交给系统浏览器打开的 http/https 地址。 */
export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false
  if (/\s/.test(value)) return false
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.hostname.length > 0
  } catch {
    return false
  }
}

/** 扫描一段纯文本里的所有裸链接（位置是文本内偏移）。 */
export function findUrls(text: string): UrlMatch[] {
  const result: UrlMatch[] = []
  const pattern = new RegExp(URL_PATTERN.source, 'gi')
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    const url = trimUrl(match[0])
    if (url && isHttpUrl(url)) {
      result.push({ url, start: match.index, end: match.index + url.length })
    }
    if (match.index === pattern.lastIndex) pattern.lastIndex += 1
  }
  return result
}

/** 找到某个文本偏移（光标/点击位置）所在的裸链接。 */
export function findUrlAt(text: string, offset: number): string | null {
  for (const match of findUrls(text)) {
    if (offset >= match.start && offset <= match.end) return match.url
  }
  return null
}
