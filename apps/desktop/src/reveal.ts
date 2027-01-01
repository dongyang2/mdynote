/**
 * 启动页完成使命：显示隐藏的主窗口，并关闭不透明的小启动窗。
 * 轻量入口，不依赖 React 主包；窗口还没准备好时短暂重试。
 */
import { invoke } from '@tauri-apps/api/core'
import { loadWindowSize } from './core/windowSize'

let attempts = 0

function retry() {
  attempts += 1
  if (attempts < 300) window.setTimeout(tryReveal, 50)
}

const savedSize = loadWindowSize()
const revealArgs = savedSize
  ? {
      width: savedSize.width,
      height: savedSize.height,
      ...(savedSize.x !== undefined && savedSize.y !== undefined
        ? { x: savedSize.x, y: savedSize.y }
        : {}),
    }
  : {}

function tryReveal() {
  void invoke('reveal_main', revealArgs).catch(retry)
}

if (typeof window !== 'undefined') {
  if (new URLSearchParams(window.location.search).get('files') === '1') {
    const hint = document.querySelector('.boot-fallback-hint')
    if (hint) hint.textContent = '正在打开文件…'
  }
  window.setTimeout(tryReveal, 0)
}
