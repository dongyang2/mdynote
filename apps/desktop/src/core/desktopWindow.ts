import { getCurrentWindow } from '@tauri-apps/api/window'

export type DesktopRole = 'files' | 'notebook' | 'combined'

/** 仅 Windows Tauri 分窗；其他平台和浏览器原型继续使用原入口。 */
export function desktopRole(): DesktopRole {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return 'combined'
  try {
    const label = getCurrentWindow().label
    if (label === 'files') return 'files'
    if (label === 'main' && /Windows/i.test(navigator.userAgent)) return 'notebook'
  } catch {
    // 浏览器原型没有原生窗口。
  }
  return 'combined'
}

/** 同一 Windows 文件可能来自拖入、文件选择器或 Rust canonicalize。 */
export function windowFileKey(path: string): string {
  if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(path)) return path
  return path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').replace(/\\/g, '/').toLowerCase()
}
