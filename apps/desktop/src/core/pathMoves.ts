import type { NotebookData, NotebookEntry } from './notebook'
import type { NotebookMeta } from './meta'
import type { LoadedNotebookUiState, NotebookUiState } from './uiState'
import type { NotePathMove } from './notebook'

export interface StablePathMoves {
  note: Map<string, string>
  folder: Map<string, string>
}

function uniqueNewPaths(entries: NotebookEntry[], kind: 'note' | 'folder') {
  const counts = new Map<string, number>()
  const paths = new Map<string, string>()
  for (const entry of entries) {
    if (entry.kind !== kind || !entry.id) continue
    counts.set(entry.id, (counts.get(entry.id) ?? 0) + 1)
    paths.set(entry.id, entry.path)
  }
  for (const [id, count] of counts) {
    if (count !== 1) paths.delete(id)
  }
  return paths
}

function buildMoves(
  oldEntries: Array<{ id?: string | null; path: string }>,
  newPaths: Map<string, string>,
) {
  const moves = new Map<string, string>()
  for (const old of oldEntries) {
    if (!old.id) continue
    const next = newPaths.get(old.id)
    if (next && next !== old.path) moves.set(old.path, next)
  }
  return moves
}

/** 用笔记/文件夹的稳定 ID 对比旧 meta 与新扫描结果，得到旧路径→新路径。 */
export function computeStablePathMoves(
  meta: NotebookMeta,
  data: NotebookData,
): StablePathMoves {
  const newNotes = uniqueNewPaths(data.entries, 'note')
  const newFolders = uniqueNewPaths(data.entries, 'folder')
  return {
    note: buildMoves(meta.notes, newNotes),
    folder: buildMoves(meta.folders, newFolders),
  }
}

export function noteMovePairs(moves: StablePathMoves): NotePathMove[] {
  return Array.from(moves.note, ([oldPath, newPath]) => ({ oldPath, newPath }))
}

function remapRecord<Value>(
  record: Record<string, Value> | undefined,
  map: Map<string, string>,
) {
  if (!record) return record
  return Object.fromEntries(
    Object.entries(record).map(([path, value]) => [map.get(path) ?? path, value]),
  ) as Record<string, Value>
}

function remapList(list: string[] | undefined, map: Map<string, string>) {
  if (!list) return list
  const seen = new Set<string>()
  const next: string[] = []
  for (const path of list) {
    const mapped = map.get(path) ?? path
    if (seen.has(mapped)) continue
    seen.add(mapped)
    next.push(mapped)
  }
  return next
}

/** 把打开标签、光标、滚动、大纲和文件树展开状态一起搬到新路径。 */
export function remapUiStatePaths<T extends LoadedNotebookUiState | NotebookUiState>(
  ui: T,
  moves: StablePathMoves,
): T {
  return {
    ...ui,
    openPaths: remapList(ui.openPaths, moves.note) ?? [],
    activePath: moves.note.get(ui.activePath) ?? ui.activePath,
    cursor: remapRecord(ui.cursor, moves.note) ?? {},
    ...(ui.scroll ? { scroll: remapRecord(ui.scroll, moves.note) } : {}),
    treeExpanded: remapList(ui.treeExpanded, moves.folder),
    outlineCollapsed: remapRecord(ui.outlineCollapsed, moves.note) ?? {},
  } as T
}
