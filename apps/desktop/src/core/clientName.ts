import { fileNameOf, isMarkdownPath } from './externalFile'

/**
 * 客户端界面里展示的文件全名。
 *
 * 规则与文件树保持一致：
 * - Markdown（.md / .markdown）：frontmatter title 优先，否则文件名去掉扩展名；
 *   对用户不展示 .md / .markdown 这个格式后缀；
 * - .txt 和其他文件：保留完整文件名（含扩展名）。
 *
 * 标签、文件树、悬停提示都走这套规则；开发者看到的真实文件名仍可带格式后缀。
 */
export function clientDisplayName(path: string, title?: string | null): string {
  const base = fileNameOf(path)
  if (!isMarkdownPath(path)) return base
  const provided = title?.trim()
  if (provided) {
    return provided.replace(/\.(?:md|markdown)$/i, '') || provided
  }
  return base.replace(/\.(?:md|markdown)$/i, '') || base
}
