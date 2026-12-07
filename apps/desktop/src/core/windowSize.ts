export interface WindowSize {
  width: number
  height: number
}

export const WINDOW_SIZE_KEY = 'mdynote.windowSize.v1'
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
    const raw = window.localStorage.getItem(WINDOW_SIZE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown }
    const { maxWidth, maxHeight } = screenLimit()
    return normalizeWindowSize(
      Number(parsed.width),
      Number(parsed.height),
      maxWidth,
      maxHeight,
    )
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
  try {
    window.localStorage.setItem(WINDOW_SIZE_KEY, JSON.stringify(normalized))
  } catch {
    // 隐私模式/存储不可用时忽略，下次仍用默认尺寸。
  }
  return normalized
}
