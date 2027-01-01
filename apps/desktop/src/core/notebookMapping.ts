import type { WorkspaceItem } from './mockWorkspace'
import type { NotebookData, NotebookEntry } from './notebook'
import { normalizeInstant, updateMetaIfChanged, type MetaEntry, type NotebookMeta } from './meta'
import { beijingInstant } from './time'

export function instantString(milliseconds: number): string {
  return beijingInstant(milliseconds || Date.now())
}

function laterInstant(a: string, b: string): string {
  const left = normalizeInstant(a)
  const right = normalizeInstant(b)
  const leftMs = Date.parse(left)
  const rightMs = Date.parse(right)
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) return leftMs >= rightMs ? left : right
  if (Number.isFinite(leftMs)) return left
  if (Number.isFinite(rightMs)) return right
  return left || right
}

export function entryToItem(entry: NotebookEntry): WorkspaceItem {
  const filename = entry.path.split('/').pop() ?? entry.title
  const markdown = /\.(md|markdown)$/i.test(entry.path)
  return {
    path: entry.path,
    kind: entry.kind,
    id: entry.id ?? undefined,
    // 非 Markdown 笔记和任意格式文件在树里显示完整文件名（含后缀）。
    title: entry.kind === 'file' || (entry.kind === 'note' && !markdown)
      ? filename
      : entry.title,
    ...(entry.headerModified ? { headerModified: entry.headerModified } : {}),
    created: instantString(entry.created),
    modified: instantString(entry.modified),
  }
}

export function notebookItems(data: NotebookData): WorkspaceItem[] {
  return data.entries.map(entryToItem)
}

/** 扫描时只持久化目录结构、身份和内容指纹变化，不因遍历顺序或文件系统时间漂移写回。 */
export function needsMetaWrite(previous: NotebookMeta, next: NotebookMeta): boolean {
  function changed(before: MetaEntry[], after: MetaEntry[]) {
    if (before.length !== after.length) return true
    const byPath = new Map(before.map((entry) => [entry.path, entry]))
    return after.some((entry) => {
      const old = byPath.get(entry.path)
      return !old || old.id !== entry.id || old.created !== entry.created ||
        old.contentHash !== entry.contentHash ||
        (old.title !== undefined && old.title !== entry.title)
    })
  }
  return previous.update !== next.update ||
    changed(previous.notes, next.notes) || changed(previous.folders, next.folders)
}

/** 写入内容后更新内容指纹；只有规范化内容 hash 真的变化了才推进 modified。 */
export function applyNoteContentHash(
  item: WorkspaceItem,
  previousHash: string | undefined,
  nextHash: string,
  now: string,
): WorkspaceItem {
  return {
    ...item,
    contentHash: nextHash,
    modified: previousHash !== undefined && previousHash !== nextHash ? now : item.modified,
  }
}

export function notebookItemsWithMeta(
  data: NotebookData,
  meta: NotebookMeta,
): { items: WorkspaceItem[]; meta: NotebookMeta } {
  const oldFoldersByPath = new Map(meta.folders.map((entry) => [entry.path, entry]))
  const oldNotesByPath = new Map(meta.notes.map((entry) => [entry.path, entry]))
  const oldFoldersById = new Map(
    meta.folders
      .filter((entry) => entry.id)
      .map((entry) => [entry.id as string, entry]),
  )
  const oldNotesById = new Map(
    meta.notes
      .filter((entry) => entry.id)
      .map((entry) => [entry.id as string, entry]),
  )
  const folders: MetaEntry[] = []
  const notes: MetaEntry[] = []
  const usedIds = new Set<string>()

  const items = data.entries.map((entry) => {
    const item = entryToItem(entry)
    const isFolder = entry.kind === 'folder'
    const byPath = (isFolder ? oldFoldersByPath : oldNotesByPath).get(entry.path)
    let stableId = entry.id ?? undefined
    // 同一 ID 出现在复制出来的两个位置时，第二个重新分配，避免合并成一条。
    if (stableId && usedIds.has(stableId)) stableId = undefined
    if (stableId) usedIds.add(stableId)

    // ID 优先；旧元数据没有 ID 时才退回路径。
    // 旧条目已有 ID、但当前文件没有 ID，说明路径被新文件复用，不能继承旧创建日期。
    let old = stableId ? (isFolder ? oldFoldersById : oldNotesById).get(stableId) : undefined
    // 文件夹即使暂时没有 marker（关闭文件夹 ID）也要按路径继承旧记录和 id；
    // 笔记路径被新文件复用时不能继承旧 id。
    if (!old && (!byPath?.id || isFolder)) old = byPath

    const created = normalizeInstant(old?.created) || item.created
    // 已有 meta 与笔记头都可能带版本时间：取较新的，保证冲突选择和显示口径一致。
    const metaModified = normalizeInstant(old?.modified) || item.modified
    const headerModified = normalizeInstant(item.headerModified ?? undefined)
    const modified = laterInstant(metaModified, headerModified)
    const contentHash = entry.kind === 'note' ? old?.contentHash : undefined
    const title =
      entry.kind === 'note' && !/\.(md|markdown)$/i.test(entry.path)
        ? item.title
        : entry.kind === 'file'
          ? item.title
          : old?.title || item.title
    const metaId = stableId ?? (isFolder ? old?.id : undefined)
    const next: MetaEntry = {
      ...(metaId ? { id: metaId } : {}),
      path: entry.path,
      created,
      modified,
      ...(contentHash ? { contentHash } : {}),
      title,
    }
    if (entry.kind === 'folder') folders.push(next)
    else if (entry.kind === 'note') notes.push(next)
    return {
      ...item,
      id: metaId,
      title,
      created,
      modified,
      ...(contentHash ? { contentHash } : {}),
    }
  })

  return {
    items,
    meta: updateMetaIfChanged(meta, { version: 1, update: meta.update, folders, notes }),
  }
}
