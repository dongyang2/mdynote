import body from '../fixtures/welcome.md?raw'
import type { WorkspaceItem } from './mockWorkspace'

/** 首次启动、还没有选择笔记区时展示的欢迎页。 */
export const WELCOME_PATH = '欢迎页面.md'
export const WELCOME_TITLE = '欢迎页面'
export const WELCOME_BODY = body

export const WELCOME_ITEM: WorkspaceItem = {
  path: WELCOME_PATH,
  kind: 'note',
  title: WELCOME_TITLE,
  created: '2026-11-29T00:00:00+08:00',
  modified: '2026-11-29T00:00:00+08:00',
  body: WELCOME_BODY,
}

/**
 * 客户端启动时是否先盖一层“正在打开笔记区”的启动页。
 * 只有存在上次笔记区、且没有强制预览欢迎页时才需要等待恢复；
 * 否则欢迎页/原型会立刻显示，不需要启动页。
 */
export function shouldShowBootSplash(options: {
  isTauri: boolean
  forceWelcome: boolean
  savedRoot: string
}): boolean {
  return options.isTauri && !options.forceWelcome && options.savedRoot.trim() !== ''
}
