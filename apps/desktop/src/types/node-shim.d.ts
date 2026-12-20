/**
 * 只为 vite.config.ts 里用到的那几个 Node API 提供最小声明。
 *
 * 为什么不装 @types/node：它的全局声明（setTimeout 返回 NodeJS.Timeout 等）
 * 会和这个项目现有的 DOM 类型打架，属于为了一个配置文件的便利去改动全项目的类型环境。
 * 这里按需声明两个模块，作用域干净。
 */

declare module 'node:fs/promises' {
  export function appendFile(file: string, data: string, encoding?: string): Promise<void>
  export function mkdir(dir: string, options?: { recursive?: boolean }): Promise<void>
}

declare module 'node:path' {
  export function resolve(...segments: string[]): string
}
