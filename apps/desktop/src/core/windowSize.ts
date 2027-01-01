import { desktopRole } from './desktopWindow'

export interface WindowSize {
  width: number
  height: number
  /** 窗口左上角（逻辑像素）；旧记录或未移动过时没有 */
  x?: number
  y?: number
}

export const WINDOW_SIZE_KEY = 'mdynote.windowSize.v1'
function sizeKey() {
  return desktopRole() === 'files' ? 'mdynote.filesWindowSize.v1' : WINDOW_SIZE_KEY
}
export const MIN_WINDOW_WIDTH = 900
export const MIN_WINDOW_HEIGHT = 600

/** 窗口尺寸存逻辑像素；过小/非法的值忽略，过大时按当前屏幕收缩。 */
export function normalizeWindowSize(
  width: number,
  height: number,
  maxWidth = Number.POSITIVE_INFINITY,
  maxHeight = Number.POSITIVE_INFINITY,
): WindowSize | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  const normalizedWidth = Math.round(
    Math.min(Math.max(width, MIN_WINDOW_WIDTH), maxWidth),
  )
  const normalizedHeight = Math.round(
    Math.min(Math.max(height, MIN_WINDOW_HEIGHT), maxHeight),
  )
  if (normalizedWidth < MIN_WINDOW_WIDTH || normalizedHeight < MIN_WINDOW_HEIGHT) {
    return null
  }
  return { width: normalizedWidth, height: normalizedHeight }
}

function normalizeWindowPosition(
  x: unknown,
  y: unknown,
): { x: number; y: number } | null {
  const positionX = Number(x)
  const positionY = Number(y)
  if (!Number.isFinite(positionX) || !Number.isFinite(positionY)) return null
  return { x: Math.round(positionX), y: Math.round(positionY) }
}

function screenLimit(): { maxWidth: number; maxHeight: number } {
  if (typeof window === 'undefined' || !window.screen) {
    return { maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }
  }
  const width = Number(window.screen.availWidth)
  const height = Number(window.screen.availHeight)
  return {
    maxWidth: width > 0 ? width : Number.POSITIVE_INFINITY,
    maxHeight: height > 0 ? height : Number.POSITIVE_INFINITY,
  }
}

export function loadWindowSize(): WindowSize | null {
  try {
    const raw = window.localStorage.getItem(sizeKey())
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      width?: unknown
      height?: unknown
      x?: unknown
      y?: unknown
    }
    const { maxWidth, maxHeight } = screenLimit()
    const size = normalizeWindowSize(
      Number(parsed.width),
      Number(parsed.height),
      maxWidth,
      maxHeight,
    )
    if (!size) return null
    const position = normalizeWindowPosition(parsed.x, parsed.y)
    return position ? { ...size, ...position } : size
  } catch {
    return null
  }
}

export function saveWindowSize(size: WindowSize): WindowSize | null {
  const { maxWidth, maxHeight } = screenLimit()
  const normalized = normalizeWindowSize(
    size.width,
    size.height,
    maxWidth,
    maxHeight,
  )
  if (!normalized) return null
  const position = normalizeWindowPosition(size.x, size.y)
  const value = position ? { ...normalized, ...position } : normalized
  try {
    window.localStorage.setItem(sizeKey(), JSON.stringify(value))
  } catch {
    // 隐私模式/存储不可用时忽略，下次仍用默认尺寸。
  }
  return value
}
