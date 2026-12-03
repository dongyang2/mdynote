import type { WorkspaceItem } from './mockWorkspace'
import type { NotebookData, NotebookEntry } from './notebook'
import { normalizeInstant, type MetaEntry, type NotebookMeta } from './meta'
import { beijingInstant } from './time'

export function instantString(milliseconds: number): string {
  return beijingInstant(milliseconds || Date.now())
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
    created: instantString(entry.created),
    modified: instantString(entry.modified),
  }
}

export function notebookItems(data: NotebookData): WorkspaceItem[] {
  return data.entries.map(entryToItem)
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
    const modified = item.modified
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
      title,
    }
    if (entry.kind === 'folder') folders.push(next)
    else if (entry.kind === 'note') notes.push(next)
    return { ...item, id: metaId, title, created, modified }
  })

  return { items, meta: { version: 1, folders, notes } }
}
