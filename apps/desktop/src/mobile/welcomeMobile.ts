import body from '../fixtures/welcome-mobile.md?raw'

/**
 * 安卓版首启欢迎页（按手机版面重写，不是桌面那份的搬运）。
 *
 * 它是一篇「虚拟笔记」：不进笔记区的文件树、不落盘、也不写进
 * ui-state-mobile.json 或 localStorage——否则下次启动会去读一个不存在的文件。
 * 桌面端的对应实现见 core/welcome.ts。
 */
export const WELCOME_MOBILE_PATH = 'mdynote:welcome'
export const WELCOME_MOBILE_TITLE = '欢迎使用 mdynote'
export const WELCOME_MOBILE_BODY = body

/** 判断某个路径是不是欢迎页（用于跳过读盘 / 写盘）。 */
export function isWelcomePath(path: string | null | undefined): boolean {
  return path === WELCOME_MOBILE_PATH
}
