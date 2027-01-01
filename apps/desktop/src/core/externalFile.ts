import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { splitFrontmatter } from './frontmatter'
import { isTauriRuntime } from './notebook'

export interface ExternalTextFile {
  /** 磁盘绝对路径 */
  path: string
  /** 文件名（含后缀） */
  name: string
  /** 文件原始内容 */
  content: string
}

/**
 * 独立文件在内存里的拆分结果。
 * `prefix` 原样保存 frontmatter 及其后的空行，保存时只替换正文，
 * 不重新序列化 YAML（避免改掉别人的注释/顺序/引号）。
 */
export interface PreparedMarkdownFile {
  bom: string
  prefix: string
  body: string
  crlf: boolean
  /** frontmatter 解析结果，用于标签标题等；不参与写回。 */
  data: Record<string, unknown>
  hasFrontmatter: boolean
}

export interface ExternalTabsSession {
  paths: string[]
  active: string
}

const EXTERNAL_TABS_KEY = 'mdynote.externalTabs.v1'
const FILES_WINDOW_TABS_KEY = 'mdynote.filesWindowTabs.v1'
const LEGACY_EXTERNAL_TABS_KEY = 'mnote.externalTabs.v1'

/**
 * 常见纯文本扩展名：按纯文本打开（不做 Markdown 解析）。
 * 客户端"官方支持"的仍然只有 Markdown 和 txt；这些只是能只读/纯文本编辑地打开。
 */
export const PLAIN_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  'txt', 'text', 'log', 'json', 'jsonc', 'json5', 'xml', 'xsd', 'xsl', 'svg', 'yaml', 'yml',
  'toml', 'ini', 'cfg', 'conf', 'properties', 'env', 'csv', 'tsv', 'html', 'htm', 'xhtml',
  'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'kt', 'c',
  'h', 'cc', 'cpp', 'cxx', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'pl', 'lua', 'r', 'sql',
  'sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1', 'tex', 'sty', 'cls', 'bib', 'rst', 'adoc',
  'org', 'diff', 'patch', 'srt', 'vtt', 'ics',
  'proto', 'graphql', 'gql', 'vue', 'svelte', 'astro', 'swift', 'dart', 'scala', 'groovy',
  'gradle', 'mk', 'cmake', 'm', 'mm',
])

/** 没有扩展名、但很常见的纯文本文件名（小写比较）。 */
const PLAIN_TEXT_FILENAMES: ReadonlySet<string> = new Set([
  '.gitignore', '.gitattributes', '.editorconfig', '.env', '.npmrc', '.prettierrc',
  '.eslintrc', 'dockerfile', 'makefile', 'rakefile', 'gemfile', 'procfile', 'license',
  'readme', 'changelog',
])

function extensionOf(path: string): string {
  const name = fileNameOf(path).toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1) : ''
}

/** 是不是按纯文本处理的文件（不含 Markdown）。 */
export function isPlainTextFile(path: string): boolean {
  const name = fileNameOf(path).toLowerCase()
  if (PLAIN_TEXT_FILENAMES.has(name)) return true
  const extension = extensionOf(path)
  return extension !== '' && PLAIN_TEXT_EXTENSIONS.has(extension)
}

/** Markdown 或受支持的纯文本。 */
export function isSupportedTextFile(path: string): boolean {
  return isMarkdownPath(path) || isPlainTextFile(path)
}

/** 打开单个文本文件（筛选默认 md/txt，也支持常见纯文本）；取消时返回 null。 */
export async function openTextFile(): Promise<ExternalTextFile | null> {
  return invoke<ExternalTextFile | null>('open_text_file')
}

/** 按绝对路径读取 Markdown 文件（用于恢复标签和拖拽打开）。 */
export async function readMarkdownFile(path: string): Promise<string> {
  return invoke<string>('read_markdown_file', { path })
}

/** 把编辑后的内容写回原文件（绝对路径）。 */
export async function writeMarkdownFile(path: string, content: string): Promise<void> {
  await invoke('write_markdown_file', { path, content })
}

export function isMarkdownPath(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path)
}

export function isAbsoluteFilePath(path: string): boolean {
  return (
    /^[A-Za-z]:[\\/]/.test(path) ||
    path.startsWith('/') ||
    path.startsWith('\\\\')
  )
}

/**
 * 笔记区外的 Markdown 文件。
 * 笔记区路径是相对路径，所以绝对路径即可和文件树里的笔记区分开。
 */
export function isExternalMarkdownPath(path: string): boolean {
  return isMarkdownPath(path) && isAbsoluteFilePath(path)
}

/** 笔记区外的、受支持的文本文件（Markdown 或常见纯文本）。 */
export function isExternalTextPath(path: string): boolean {
  return isSupportedTextFile(path) && isAbsoluteFilePath(path)
}

/** 笔记区外的纯文本文件（非 Markdown）。 */
export function isExternalPlainTextPath(path: string): boolean {
  return isPlainTextFile(path) && !isMarkdownPath(path) && isAbsoluteFilePath(path)
}

export function fileNameOf(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || path
}

/** 标签页显示名：frontmatter title 优先，否则用文件名去后缀。 */
export function externalTitleFor(
  path: string,
  data: Record<string, unknown>,
): string {
  const title = data.title
  if (typeof title === 'string' && title.trim()) return title.trim()
  const name = fileNameOf(path)
  return name.replace(/\.[^.]+$/, '') || name
}

export function loadExternalTabsSession(filesWindow = false): ExternalTabsSession {
  try {
    const raw = filesWindow
      ? localStorage.getItem(FILES_WINDOW_TABS_KEY)
      : localStorage.getItem(EXTERNAL_TABS_KEY) ?? localStorage.getItem(LEGACY_EXTERNAL_TABS_KEY)
    if (!raw) return { paths: [], active: '' }
    const parsed = JSON.parse(raw) as { paths?: unknown; active?: unknown }
    const paths = Array.isArray(parsed.paths)
      ? Array.from(
          new Set(
            parsed.paths.filter(
              (path): path is string =>
                typeof path === 'string' && isExternalTextPath(path),
            ),
          ),
        )
      : []
    const active =
      typeof parsed.active === 'string' && paths.includes(parsed.active)
        ? parsed.active
        : ''
    return { paths, active }
  } catch {
    return { paths: [], active: '' }
  }
}

export function saveExternalTabsSession(session: ExternalTabsSession, filesWindow = false): void {
  try {
    localStorage.setItem(
      filesWindow ? FILES_WINDOW_TABS_KEY : EXTERNAL_TABS_KEY,
      JSON.stringify({ version: 1, ...session }),
    )
  } catch {
    // localStorage 不可用时只影响下次恢复。
  }
}

/**
 * 拆分 BOM / frontmatter / 正文，并记录原文件换行风格。
 * frontmatter 不合法时按普通正文处理，不做破坏性改写。
 */
export function prepareMarkdownFile(raw: string): PreparedMarkdownFile {
  const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : ''
  const text = bom ? raw.slice(1) : raw
  const crlf = text.includes('\r\n')
  let prefix = ''
  let body = text
  let data: Record<string, unknown> = {}
  let hasFrontmatter = false

  try {
    const parsed = splitFrontmatter(text)
    if (parsed.hasFrontmatter) {
      prefix = text.slice(0, text.length - parsed.body.length)
      body = parsed.body
      data = parsed.data
      hasFrontmatter = true
    }
  } catch {
    // 不是合法 YAML：整份文件当正文，交给编辑器解析。
  }

  return { bom, prefix, body, crlf, data, hasFrontmatter }
}

/** 保存时把编辑器输出接回原 frontmatter，并保持原换行风格。 */
export function buildMarkdownFile(prepared: PreparedMarkdownFile, body: string): string {
  let nextBody = body
  if (prepared.crlf) {
    nextBody = nextBody.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
  }
  return `${prepared.bom}${prepared.prefix}${nextBody}`
}

/** 文件所在目录的 POSIX 风格绝对路径。 */
export function directoryOf(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/')
  const index = normalized.lastIndexOf('/')
  return index >= 0 ? normalized.slice(0, index) : ''
}

/**
 * 把独立文件里的本地图片路径解析成磁盘绝对路径。
 * 相对路径以文件所在目录为基准；远程 URL / data URL 返回 null。
 */
export function resolveExternalImagePath(
  filePath: string,
  src: string,
): string | null {
  if (!filePath || !src) return null
  if (/^[A-Za-z]:[\\/]/.test(src)) return src.replace(/\\/g, '/')
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return null
  if (src.startsWith('/')) return src.replace(/\\/g, '/')

  const clean = src.split('#')[0].split('?')[0]
  if (!clean) return null
  let decoded = clean
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    // 不是合法 URL 编码时按原样处理。
  }

  const base = directoryOf(filePath)
  if (!base) return null

  const parts: string[] = []
  for (const part of [...base.split('/'), ...decoded.replace(/\\/g, '/').split('/')]) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length === 0) return null
      parts.pop()
      continue
    }
    parts.push(part)
  }
  if (parts.length === 0) return null

  // Unix 绝对路径以 / 开头，split 后首段为空；Windows 盘符段保留在 parts 里。
  const absolutePrefix = base.startsWith('/') ? '/' : ''
  return `${absolutePrefix}${parts.join('/')}`
}

/** 编辑器渲染时把独立文件的相对图片换成 Tauri asset URL。 */
export function resolveExternalImage(src: string, filePath: string): string {
  if (!src || !filePath || !isTauriRuntime()) return src
  const absolute = resolveExternalImagePath(filePath, src)
  return absolute ? convertFileSrc(absolute) : src
}

/** 读取并清空由 Windows 文件关联/命令行启动时带来的待打开文件。 */
export async function takePendingOpenFiles(): Promise<string[]> {
  return invoke<string[]>('take_pending_open_files')
}

/** 把绝对文件路径拆成「所在目录」和「文件名」；没有目录时返回 null。 */
export function splitAbsoluteFile(
  path: string,
): { dir: string; name: string } | null {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  if (index < 0) return null
  const name = path.slice(index + 1)
  if (!name) return null
  if (index === 0) return { dir: path[0], name }
  let dir = path.slice(0, index)
  // Windows 盘根：E:\a.md → 目录要保留分隔符 E:\，否则 safe_join 认不出来
  if (/^[A-Za-z]:$/.test(dir)) dir += path[index]
  return { dir, name }
}
