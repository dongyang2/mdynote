const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

/** 把毫秒时间写成北京时间 ISO 字符串，精确到秒。 */
export function beijingInstant(milliseconds: number): string {
  const shifted = new Date(milliseconds + BEIJING_OFFSET_MS)
  return shifted.toISOString().replace(/\.\d{3}Z$/, '+08:00')
}

/**
 * 规范化已有时间：
 * - YYYY-MM-DD 视为北京时间当天 0 点；
 * - 其他可解析时间转换成 +08:00 秒级。
 */
export function normalizeBeijingInstant(value: unknown): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return beijingInstant(value.getTime())
  }
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T00:00:00+08:00`
    const parsed = new Date(text)
    if (Number.isFinite(parsed.getTime())) return beijingInstant(parsed.getTime())
    return text
  }
  return ''
}

/** 只取北京时间日期部分，用于文件树/提示。 */
export function beijingDate(value: string): string {
  return value.slice(0, 10)
}
