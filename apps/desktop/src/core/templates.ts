/** 模板存放目录（相对笔记区根目录），模板就是一普通 Markdown 文件。 */
export const TEMPLATE_DIR = '.mdynote/mold'

export interface NoteTemplate {
  /** 文件名，例如「会议记录.md」 */
  name: string
  /** 相对笔记区的路径，例如「.mdynote/mold/会议记录.md」 */
  path: string
}

/** 从文件名得到展示用标题（去掉 .md）。 */
export function templateTitle(name: string): string {
  const title = name.replace(/\.md$/i, '').trim()
  return title || '未命名模板'
}

/** 模板文件的相对路径。 */
export function templatePath(name: string): string {
  return `${TEMPLATE_DIR}/${name}`
}

/** 用户输入的名字 → 合法的模板文件名（补 .md、去掉路径分隔符等非法字符）。 */
export function buildTemplateFileName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\.md$/i, '')
    .trim()
  const title = cleaned || '未命名模板'
  return `${title}.md`
}
