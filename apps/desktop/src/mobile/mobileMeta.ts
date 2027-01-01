/**
 * 移动端对 `.mdynote/sync/meta.yaml` 的读写口径。
 *
 * 文件格式、YAML 读写、时间规范化全部复用桌面端的 `core/meta.ts` + `core/time.ts`
 * （全端共用同一份文件：Linux / macOS / iOS / 鸿蒙 / 桌面 / 安卓）。
 *
 * 和桌面端 `core/notebookMapping.ts` 一样：已有记录沿用 meta 的 created / modified /
 * contentHash；`modified` 是内容版本时间，只在规范化内容 hash 变化时更新。
 * 安卓 SAF 扫描拿不到文件时间（created / modified 都是 0），所以新条目只能补「现在」，
 * 桌面端有真实文件时间可用于初始化。
 */
import { updateMetaIfChanged, type MetaEntry, type NotebookMeta } from '../core/meta'
import { beijingInstant, normalizeBeijingInstant } from '../core/time'
import type { Entry } from './NoteTree'

function instantToMillis(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path)
}

function laterInstant(a: string, b: string): string {
  const left = normalizeBeijingInstant(a)
  const right = normalizeBeijingInstant(b)
  const leftMs = Date.parse(left)
  const rightMs = Date.parse(right)
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) return leftMs >= rightMs ? left : right
  if (Number.isFinite(leftMs)) return left
  if (Number.isFinite(rightMs)) return right
  return left || right
}

/**
 * 扫描条目 + meta.yaml → 带创建/修改时间的条目 + 合并后的 meta。
 *
 * - id 优先、路径兜底（和桌面端一致）；目录的 id 在安卓上读不到，沿用 meta 里旧的；
 * - 笔记的 created 从 meta 继承，这样跨设备/跨端保持一致；
 * - 已有记录的 modified / contentHash 从 meta 继承；扫描时间只用于新记录；
 * - 附件类文件（kind = file）不进 meta（和桌面端一致），时间留 0；
 * - 返回的条目把 meta 的 ISO 时间换回毫秒，给移动端排序用。
 */
export function mergeEntriesWithMeta(
  entries: Entry[],
  meta: NotebookMeta,
): { entries: Entry[]; meta: NotebookMeta } {
  const oldFoldersByPath = new Map(meta.folders.map((entry) => [entry.path, entry]))
  const oldNotesByPath = new Map(meta.notes.map((entry) => [entry.path, entry]))
  const oldFoldersById = new Map(
    meta.folders.filter((entry) => entry.id).map((entry) => [entry.id as string, entry]),
  )
  const oldNotesById = new Map(
    meta.notes.filter((entry) => entry.id).map((entry) => [entry.id as string, entry]),
  )
  const folders: MetaEntry[] = []
  const notes: MetaEntry[] = []
  const usedIds = new Set<string>()
  const now = beijingInstant(Date.now())

  const nextEntries = entries.map((entry) => {
    const isFolder = entry.kind === 'folder'
    const isNote = entry.kind === 'note'
    if (entry.kind === 'file') {
      // 附件不进 meta，也没法从 meta 拿时间
      return { ...entry }
    }
    const byPath = (isFolder ? oldFoldersByPath : oldNotesByPath).get(entry.path)
    let stableId = entry.id ?? undefined
    if (stableId && usedIds.has(stableId)) stableId = undefined
    if (stableId) usedIds.add(stableId)
    let old = stableId ? (isFolder ? oldFoldersById : oldNotesById).get(stableId) : undefined
    if (!old && (!byPath?.id || isFolder)) old = byPath

    const created =
      normalizeBeijingInstant(old?.created) ||
      (entry.created > 0 ? beijingInstant(entry.created) : now)
    // 已有记录沿用 meta 的内容版本时间；扫描到的文件时间只用于新记录初始化。
    const metaModified =
      normalizeBeijingInstant(old?.modified) ||
      (entry.modified > 0 ? beijingInstant(entry.modified) : created)
    const modified = laterInstant(metaModified, normalizeBeijingInstant(entry.headerModified ?? undefined))
    const contentHash = isNote ? old?.contentHash : undefined
    // 标题以这次扫描到的为准：重命名后文件名变了，不能用旧 meta 里的标题盖住
    const title = entry.title
    const metaId = stableId ?? (isFolder ? old?.id : undefined)
    const metaEntry: MetaEntry = {
      ...(metaId ? { id: metaId } : {}),
      path: entry.path,
      created,
      modified,
      ...(contentHash ? { contentHash } : {}),
      title,
    }
    if (isFolder) folders.push(metaEntry)
    else if (isNote) notes.push(metaEntry)
    return {
      ...entry,
      id: metaId ?? null,
      title,
      created: instantToMillis(created, entry.created),
      modified: instantToMillis(modified, entry.modified),
    }
  })

  return {
    entries: nextEntries,
    meta: updateMetaIfChanged(meta, {
      version: 1,
      update: meta.update,
      folders,
      notes,
    }),
  }
}

function remapOne(entry: MetaEntry, from: string, to: string): MetaEntry {
  if (entry.path === from) return { ...entry, path: to }
  if (entry.path.startsWith(`${from}/`)) return { ...entry, path: to + entry.path.slice(from.length) }
  return entry
}

/** 重命名 / 移动后同步 meta 里的路径（目录下的子孙条目一起改）。 */
export function remapMetaPaths(meta: NotebookMeta, from: string, to: string): NotebookMeta {
  if (!from || !to || from === to) return meta
  return updateMetaIfChanged(meta, {
    version: 1,
    update: meta.update,
    folders: meta.folders.map((entry) => remapOne(entry, from, to)),
    notes: meta.notes.map((entry) => remapOne(entry, from, to)),
  })
}

/** 删除条目（目录则连带子孙）后从 meta 移除。 */
export function removeMetaPath(meta: NotebookMeta, path: string): NotebookMeta {
  if (!path) return meta
  const keep = (entry: MetaEntry) => entry.path !== path && !entry.path.startsWith(`${path}/`)
  return updateMetaIfChanged(meta, {
    version: 1,
    update: meta.update,
    folders: meta.folders.filter(keep),
    notes: meta.notes.filter(keep),
  })
}

/**
 * 保存笔记后更新内容指纹；只有旧指纹存在且与新指纹不同才推进 modified。
 * 旧记录没有 contentHash 时只补指纹，不动 modified。
 */
export function updateMetaNoteContent(
  meta: NotebookMeta,
  path: string,
  contentHash: string,
  modified: string,
): NotebookMeta {
  if (!meta.notes.some((entry) => entry.path === path)) return meta
  return updateMetaIfChanged(meta, {
    version: 1,
    update: meta.update,
    folders: meta.folders,
    notes: meta.notes.map((entry) => {
      if (entry.path !== path) return entry
      const changed =
        entry.contentHash !== undefined && entry.contentHash !== contentHash
      return {
        ...entry,
        contentHash,
        modified: changed ? modified : entry.modified,
      }
    }),
  })
}
