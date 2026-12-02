import { invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from './notebook'

/** 用系统默认浏览器打开 http/https 链接（Tauri 里走 Rust 命令）。 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  await invoke('open_external_url', { url })
}
