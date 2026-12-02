/**
 * 标题 -> Windows 文件名。
 * 思路：非法字符映射成“看起来几乎一样、但全平台合法”的全角字符。
 */

const ILLEGAL_MAP: Record<string, string> = {
  '\\': '＼',
  '/': '／',
  ':': '：',
  '*': '＊',
  '?': '？',
  '"': '＂',
  '<': '＜',
  '>': '＞',
  '|': '｜',
}

const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i

/** djb2，够短、稳定，仅用于超长文件名的后缀 */
export function shortHash(input: string): string {
  let hash = 5381
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0
  }
  return hash.toString(16).padStart(8, '0').slice(0, 8)
}

export function sanitizeTitle(title: string): string {
  let name = Array.from(title.trim())
    .map((ch) => ILLEGAL_MAP[ch] ?? ch)
    .join('')

  // 控制字符
  name = name.replace(/[\u0000-\u001f\u007f]/g, '')
  // Windows 不允许结尾是点或空格
  name = name.replace(/[. ]+$/g, '')

  if (!name) name = '未命名'
  if (RESERVED.test(name)) name = `_${name}`

  return name
}

export function titleToFilename(title: string, maxLength = 120): string {
  let name = sanitizeTitle(title)
  const chars = Array.from(name)
  if (chars.length > maxLength) {
    name = `${chars.slice(0, maxLength).join('')}~${shortHash(title)}`
  }
  return `${name}.md`
}

export function uniqueFilename(
  filename: string,
  exists: (candidate: string) => boolean,
): string {
  if (!exists(filename)) return filename
  const base = filename.replace(/\.md$/i, '')
  for (let i = 2; i < 10_000; i += 1) {
    const candidate = `${base} (${i}).md`
    if (!exists(candidate)) return candidate
  }
  throw new Error(`无法生成唯一文件名: ${filename}`)
}
