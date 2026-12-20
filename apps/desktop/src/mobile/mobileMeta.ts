/**
 * 移动端对 `.mdynote/sync/meta.yaml` 的读写口径。
 *
 * 文件格式、YAML 读写、时间规范化全部复用桌面端的 `core/meta.ts` + `core/time.ts`
 * （全端共用同一份文件：Linux / macOS / iOS / 鸿蒙 / 桌面 / 安卓）。
 *
 * 和桌面端 `core/notebookMapping.ts` 的差别只有一处：安卓 SAF 扫描拿不到文件时间
 * （`created` / `modified` 都是 0），所以这里遇到 0 时**沿用 meta 里的值**，
 * 并给还没有记录的新条目补上「现在」；桌面端有真实文件时间，不带这个问题。
 */
import type { MetaEntry, NotebookMeta } from '../core/meta'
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

/**
 * 扫描条目 + meta.yaml → 带创建/修改时间的条目 + 合并后的 meta。
 *
 * - id 优先、路径兜底（和桌面端一致）；目录的 id 在安卓上读不到，沿用 meta 里旧的；
 * - 笔记的 created 从 meta 继承，这样跨设备/跨端保持一致；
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
    // modified 取「扫描到的」和「meta 里已有的」较新的那个：本地条目里的时间是从 meta
    // 合并来的（安卓扫不到文件时间），不能拿旧的盖掉保存时刚更新的 modified。
    const scannedModified = entry.modified > 0 ? beijingInstant(entry.modified) : ''
    const oldModified = normalizeBeijingInstant(old?.modified)
    const modified =
      scannedModified && oldModified
        ? Date.parse(scannedModified) >= Date.parse(oldModified)
          ? scannedModified
          : oldModified
        : scannedModified || oldModified || created
    // 标题以这次扫描到的为准：重命名后文件名变了，不能用旧 meta 里的标题盖住
    const title = entry.title
    const metaId = stableId ?? (isFolder ? old?.id : undefined)
    const metaEntry: MetaEntry = {
      ...(metaId ? { id: metaId } : {}),
      path: entry.path,
      created,
      modified,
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

  return { entries: nextEntries, meta: { version: 1, folders, notes } }
}

function remapOne(entry: MetaEntry, from: string, to: string): MetaEntry {
  if (entry.path === from) return { ...entry, path: to }
  if (entry.path.startsWith(`${from}/`)) return { ...entry, path: to + entry.path.slice(from.length) }
  return entry
}

/** 重命名 / 移动后同步 meta 里的路径（目录下的子孙条目一起改）。 */
export function remapMetaPaths(meta: NotebookMeta, from: string, to: string): NotebookMeta {
  if (!from || !to || from === to) return meta
  return {
    version: 1,
    folders: meta.folders.map((entry) => remapOne(entry, from, to)),
    notes: meta.notes.map((entry) => remapOne(entry, from, to)),
  }
}

/** 删除条目（目录则连带子孙）后从 meta 移除。 */
export function removeMetaPath(meta: NotebookMeta, path: string): NotebookMeta {
  if (!path) return meta
  const keep = (entry: MetaEntry) => entry.path !== path && !entry.path.startsWith(`${path}/`)
  return {
    version: 1,
    folders: meta.folders.filter(keep),
    notes: meta.notes.filter(keep),
  }
}

/** 保存笔记后更新它的 modified（没有记录时不动）。 */
export function touchMetaNote(
  meta: NotebookMeta,
  path: string,
  modified: string,
): NotebookMeta {
  if (!meta.notes.some((entry) => entry.path === path)) return meta
  return {
    version: 1,
    folders: meta.folders,
    notes: meta.notes.map((entry) =>
      entry.path === path ? { ...entry, modified } : entry,
    ),
  }
}
