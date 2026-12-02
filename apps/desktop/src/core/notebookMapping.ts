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
  const oldFolders = new Map(meta.folders.map((entry) => [entry.path, entry]))
  const oldNotes = new Map(meta.notes.map((entry) => [entry.path, entry]))
  const folders: MetaEntry[] = []
  const notes: MetaEntry[] = []

  const items = data.entries.map((entry) => {
    const item = entryToItem(entry)
    const old =
      entry.kind === 'folder'
        ? oldFolders.get(entry.path)
        : entry.kind === 'note'
          ? oldNotes.get(entry.path)
          : undefined
    const created = normalizeInstant(old?.created) || item.created
    const modified = item.modified
    const title =
      entry.kind === 'note' && !/\.(md|markdown)$/i.test(entry.path)
        ? item.title
        : entry.kind === 'file'
          ? item.title
          : old?.title || item.title
    const next = { path: entry.path, created, modified, title }
    if (entry.kind === 'folder') folders.push(next)
    else if (entry.kind === 'note') notes.push(next)
    return { ...item, title, created, modified }
  })

  return { items, meta: { version: 1, folders, notes } }
}
