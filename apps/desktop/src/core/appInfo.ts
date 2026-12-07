import tauriConfig from '../../src-tauri/tauri.conf.json'

export interface FrameworkVersion {
  readonly name: string
  readonly version: string
}

/**
 * 应用版本。直接读 src-tauri/tauri.conf.json，不在这里另存一份常量。
 *
 * tauri.conf.json 的 version 同时决定安装包文件名和系统里显示的版本，
 * 所以「设置 → 关于」、安装包、Cargo 元数据三处永远一致，升级版本不需要手改这里。
 */
export const APP_VERSION: string = tauriConfig.version

/**
 * 当前实际安装/锁定的框架版本。升级依赖后同步更新；
 * 应用版本升级不会自动改这里，避免把“依赖没动”的版本写错。
 */
export const FRAMEWORK_VERSIONS: readonly FrameworkVersion[] = [
  { name: 'Tauri', version: '2.12.7' },
  { name: 'React', version: '19.3.1' },
  { name: 'TipTap', version: '3.35.0' },
  { name: 'Ant Design', version: '6.7.2' },
  { name: 'Vite', version: '8.4.0' },
]

/** WebView2 运行时版本从 UA 里取；非 Tauri/WebView2 环境返回 null。 */
export function webviewVersion(userAgent = navigator.userAgent): string | null {
  if (!userAgent) return null
  const match = userAgent.match(/(?:Edg|WebView2)\/([\d.]+)/i)
  return match?.[1] ?? null
}
