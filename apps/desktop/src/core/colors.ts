export interface HighlightTone {
  tone: string
  label: string
  color: string
}

export const HIGHLIGHT_TONES: HighlightTone[] = [
  { tone: 'yellow', label: '黄', color: '#fff3a3' },
  { tone: 'green', label: '绿', color: '#c8f7c5' },
  { tone: 'blue', label: '蓝', color: '#bde0fe' },
  { tone: 'pink', label: '粉', color: '#ffc8dd' },
  { tone: 'purple', label: '紫', color: '#e0c3fc' },
  { tone: 'orange', label: '橙', color: '#ffd6a5' },
  { tone: 'red', label: '红', color: '#ffb3b3' },
]

export const DEFAULT_HIGHLIGHT_PALETTE = [
  '#fff3a3',
  '#aac2a8',
  '#bde0fe',
  '#ffc8dd',
  '#e0c3fc',
  '#ffd6a5',
  '#ffb3b3',
  '#b5f5ec',
  '#e9e9e9',
  '#d3f261',
  '#ffd6e7',
  '#c5e1ff',
]

/**
 * 字色默认调色板（12 个）：黑/灰/白 + 红橙黄绿青蓝紫 + 粉/棕。
 * 高亮的那套（DEFAULT_HIGHLIGHT_PALETTE）保持不动。
 */
export const DEFAULT_TEXT_PALETTE = [
  '#1f2329', // 黑
  '#8a8f98', // 灰
  '#ffffff', // 白
  '#e5484d', // 红
  '#f5a623', // 橙
  '#f2cc0c', // 黄
  '#30a46c', // 绿
  '#00b8d9', // 青
  '#0091ff', // 蓝
  '#8e4ec6', // 紫
  '#e93e8e', // 粉
  '#8b5e3c', // 棕
]

/** #rgb / #rrggbb / rgb()/rgba() -> #rrggbb；不认识的返回 null */
export function normalizeHexColor(input: string | null | undefined): string | null {
  if (!input) return null
  const value = input.trim().toLowerCase()

  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value)
  if (rgb) {
    const hex = rgb
      .slice(1, 4)
      .map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0'))
      .join('')
    return `#${hex}`
  }

  if (/^#[0-9a-f]{3}$/.test(value)) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
  }
  if (/^#[0-9a-f]{6}$/.test(value)) return value
  return null
}

export function isHexColor(input: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(input)
}

export const DEFAULT_OUTLINE_PALETTE = [
  '#476297',
  '#27ae60',
  '#d35400',
  '#c0392b',
  '#8e44ad',
  '#16a085',
  '#7f8c8d',
  '#1f2329',
]
