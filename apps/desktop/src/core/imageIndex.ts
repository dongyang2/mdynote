/**
 * 图片索引 `.mdynote/sync/images.json`（全端共用，参与同步）。
 *
 * 桌面端由 Rust `src-tauri/src/image_index.rs` 维护；安卓的根是 SAF URI，
 * Rust 那套基于真实路径的 fs 用不了，所以这里用 TS 复刻同一套语义
 * （`readWorkspaceFile` / `writeWorkspaceFile` 在桌面和 SAF 上都能用）。
 * 读写格式与 Rust 完全一致：`{ version, update, images: [{ id, filename, path, references: [{ note, link }] }] }`。
 */
import { readWorkspaceFile, writeWorkspaceFile } from './notebook'

export const IMAGE_INDEX_PATH = '.mdynote/sync/images.json'

export interface ImageReference {
  /** 引用图片的笔记路径（相对笔记区，POSIX） */
  note: string
  /** 笔记里实际使用的 Markdown 图片链接 */
  link: string
}

export interface ImageRecord {
  id: string
  filename: string
  /** 相对笔记区的图片路径，POSIX，例如 .img/2026/Chimera表1.png */
  path: string
  references: ImageReference[]
}

export interface ImageIndex {
  version: number
  /** images.json 自身的版本时间，Unix 毫秒。仅在内容变化时推进。 */
  update: number
  images: ImageRecord[]
}

export function emptyImageIndex(): ImageIndex {
  return { version: 1, update: 0, images: [] }
}

function toStringReferences(value: unknown): ImageReference[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      note: typeof item.note === 'string' ? item.note : '',
      link: typeof item.link === 'string' ? item.link : '',
    }))
    .filter((item) => item.note !== '')
}

export function normalizeImageIndex(input: unknown): ImageIndex {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const images: ImageRecord[] = []
  if (Array.isArray(record.images)) {
    for (const item of record.images) {
      if (!item || typeof item !== 'object') continue
      const source = item as Record<string, unknown>
      const path = typeof source.path === 'string' ? source.path : ''
      if (!path) continue
      images.push({
        id: typeof source.id === 'string' ? source.id : '',
        filename: typeof source.filename === 'string' ? source.filename : path.split('/').pop() ?? path,
        path,
        references: toStringReferences(source.references),
      })
    }
  }
  const version = typeof record.version === 'number' && record.version > 0 ? record.version : 1
  const update =
    typeof record.update === 'number' && Number.isFinite(record.update) && record.update > 0
      ? Math.trunc(record.update)
      : 0
  return { version, update, images }
}

export function readImageIndexUpdateFromText(text: string): number | undefined {
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const update = (parsed as Record<string, unknown>).update
    if (typeof update !== 'number' || !Number.isFinite(update) || update <= 0) return undefined
    return Math.trunc(update)
  } catch {
    return undefined
  }
}

export function touchImageIndexUpdate(index: ImageIndex, now = Date.now()): ImageIndex {
  return { ...index, update: Math.max(Math.trunc(now), index.update + 1) }
}

export async function loadImageIndex(root: string): Promise<ImageIndex> {
  try {
    const raw = await readWorkspaceFile(root, IMAGE_INDEX_PATH)
    if (!raw.trim()) return emptyImageIndex()
    return normalizeImageIndex(JSON.parse(raw))
  } catch {
    return emptyImageIndex()
  }
}

export async function saveImageIndex(root: string, index: ImageIndex): Promise<void> {
  await writeWorkspaceFile(root, IMAGE_INDEX_PATH, JSON.stringify(index, null, 2))
}

// ---- 路径换算（和 Rust 的 workspace_image_path / image_relative_path 同一套规则）----

function decodeImagePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function encodeImagePath(path: string): string {
  let encoded = ''
  for (const char of path) {
    if (char.charCodeAt(0) > 127) {
      encoded += char
      continue
    }
    if (/[A-Za-z0-9/._~-]/.test(char)) encoded += char
    else encoded += `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
  }
  return encoded
}

function isExternalImageSrc(src: string): boolean {
  const lower = src.toLowerCase()
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('asset:') ||
    lower.startsWith('file:') ||
    src.startsWith('//') ||
    src.startsWith('/') ||
    src.startsWith('\\') ||
    /^[a-zA-Z]:/.test(src)
  )
}

/** Markdown 里的图片 src → 相对笔记区根的 POSIX 路径；外部地址 / 越界返回 null。 */
export function workspaceImagePath(notePath: string, src: string): string | null {
  const clean = src.split('#')[0].split('?')[0]
  const decoded = decodeImagePath(clean)
  if (!decoded || isExternalImageSrc(decoded)) return null

  const note = notePath.replace(/\\/g, '/')
  if (!note) return null
  if (note.startsWith('/') || /^[a-zA-Z]:/.test(note)) return null

  const parts: string[] = []
  const slash = note.lastIndexOf('/')
  if (slash >= 0) parts.push(...note.slice(0, slash).split('/').filter((part) => part && part !== '.'))
  for (const part of decoded.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.pop() === undefined) return null
      continue
    }
    parts.push(part)
  }
  return parts.length > 0 ? parts.join('/') : null
}

/** 相对笔记区根的图片路径 → 从笔记所在目录出发的 Markdown 相对链接（文件名 URL 编码）。 */
export function imageRelativePath(notePath: string, workspacePath: string): string | null {
  const note = notePath.replace(/\\/g, '/')
  if (!note || note.startsWith('/') || /^[a-zA-Z]:/.test(note)) return null
  const slash = note.lastIndexOf('/')
  const depth = slash < 0 ? 0 : note.slice(0, slash).split('/').filter((part) => part && part !== '.').length
  return `${'../'.repeat(depth)}${encodeImagePath(workspacePath)}`
}

// ---- 读写操作：同一时间只跑一个（读-改-写不能互相覆盖）----

let chain: Promise<unknown> = Promise.resolve()

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task)
  chain = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

function upsertReference(references: ImageReference[], note: string, link: string): boolean {
  const existing = references.find((item) => item.note === note)
  if (existing) {
    if (existing.link === link) return false
    existing.link = link
    return true
  }
  references.push({ note, link })
  return true
}

/** 插图后登记一条记录（对应 Rust 的 image_index::register）。 */
export function registerImage(
  root: string,
  notePath: string,
  workspacePath: string,
  filename: string,
  id: string,
  link: string,
): Promise<void> {
  return serialize(async () => {
    const index = await loadImageIndex(root)
    const record = index.images.find((item) => item.path === workspacePath)
    let changed = false
    if (record) {
      if (record.id !== id) {
        record.id = id
        changed = true
      }
      if (record.filename !== filename) {
        record.filename = filename
        changed = true
      }
      if (upsertReference(record.references, notePath, link)) changed = true
    } else {
      index.images.push({ id, filename, path: workspacePath, references: [{ note: notePath, link }] })
      changed = true
    }
    if (changed) await saveImageIndex(root, touchImageIndexUpdate(index))
  })
}

/** 保存笔记后按当前图片链接更新索引里的引用（对应 sync_references；不扫描笔记区）。 */
export function syncImageReferences(
  root: string,
  notePath: string,
  srcs: string[],
): Promise<boolean> {
  return serialize(async () => {
    const links: Array<[string, string]> = []
    for (const src of srcs) {
      const workspace = workspaceImagePath(notePath, src)
      if (!workspace) continue
      const existing = links.find(([path]) => path === workspace)
      if (existing) existing[1] = src
      else links.push([workspace, src])
    }
    const index = await loadImageIndex(root)
    let changed = false
    for (const record of index.images) {
      const matched = links.find(([workspace]) => workspace === record.path)
      if (matched) {
        const current = record.references.find((item) => item.note === notePath)
        if (current?.link !== matched[1]) {
          upsertReference(record.references, notePath, matched[1])
          changed = true
        }
      } else if (record.references.some((item) => item.note === notePath)) {
        record.references = record.references.filter((item) => item.note !== notePath)
        changed = true
      }
    }
    if (changed) await saveImageIndex(root, touchImageIndexUpdate(index))
    return changed
  })
}

export interface ImageNoteMove {
  oldPath: string
  newPath: string
  /** 笔记里的图片链接变化（workspace 指图片在笔记区里的路径） */
  links?: Array<{ workspace: string; newLink: string }>
}

/**
 * 批量把一批笔记的引用路径/链接换掉（移动文件夹时一次读改写，别每篇笔记各写一遍）。
 */
export function remapImageNotesBatch(root: string, notes: ImageNoteMove[]): Promise<void> {
  return serialize(async () => {
    if (notes.length === 0) return
    const index = await loadImageIndex(root)
    let changed = false
    for (const note of notes) {
      const links = note.links ?? []
      for (const record of index.images) {
        const next = links.find((link) => link.workspace === record.path)
        for (const reference of record.references) {
          if (reference.note === note.oldPath) {
            reference.note = note.newPath
            changed = true
          }
          if (next && reference.note === note.newPath && reference.link !== next.newLink) {
            reference.link = next.newLink
            changed = true
          }
        }
      }
    }
    if (changed) await saveImageIndex(root, touchImageIndexUpdate(index))
  })
}

export interface ImageLinkChange {
  /** 图片在笔记区里的路径 */
  workspace: string
  /** 移动后新的 Markdown 链接（可选，没有就不改链接） */
  newLink?: string
}

/**
 * 笔记改名 / 移动后同步索引：引用里的 note 路径换成新的（目录则连带子孙），
 * 有给新链接的图片顺手把 link 也改掉（对应 move_note_references / 改名后的重写）。
 */
export function remapImageNotePaths(
  root: string,
  from: string,
  to: string,
  links: ImageLinkChange[] = [],
): Promise<void> {
  return serialize(async () => {
    if (!from || !to || from === to) return
    const index = await loadImageIndex(root)
    let changed = false
    for (const record of index.images) {
      const next = links.find((item) => item.workspace === record.path)
      for (const reference of record.references) {
        if (reference.note === from) {
          reference.note = to
          changed = true
        } else if (reference.note.startsWith(`${from}/`)) {
          reference.note = to + reference.note.slice(from.length)
          changed = true
        }
        if (next?.newLink && reference.note === to && reference.link !== next.newLink) {
          reference.link = next.newLink
          changed = true
        }
      }
    }
    if (changed) await saveImageIndex(root, touchImageIndexUpdate(index))
  })
}

/** 删除笔记（目录则连带子孙）后，把索引里它的引用删掉。 */
export function removeImageNoteReferences(root: string, path: string): Promise<void> {
  return serialize(async () => {
    if (!path) return
    const index = await loadImageIndex(root)
    let changed = false
    for (const record of index.images) {
      const before = record.references.length
      record.references = record.references.filter(
        (item) => item.note !== path && !item.note.startsWith(`${path}/`),
      )
      if (record.references.length !== before) changed = true
    }
    if (changed) await saveImageIndex(root, touchImageIndexUpdate(index))
  })
}
