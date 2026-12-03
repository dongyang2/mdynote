import type { TreeSortKey, TreeSortOrder } from './mockWorkspace'
import { readWorkspaceFile, writeWorkspaceFile } from './notebook'

export const UI_STATE_PATH = '.mdynote/local/ui-state.json'

export interface NotebookUiState {
  version: 2
  openPaths: string[]
  activePath: string
  cursor: Record<string, number>
  /** 每篇笔记的滚动位置，用于恢复标签页的浏览位置。 */
  scroll?: Record<string, number>
  /** 缺省表示首次打开，UI 会默认展开全部文件夹；空数组表示用户折叠了全部文件夹。 */
  treeExpanded?: string[]
  /** 每篇笔记的大纲折叠项，key 是笔记相对路径。 */
  outlineCollapsed: Record<string, string[]>
  /** 文件树排序方式，按笔记区记忆。 */
  sortKey?: TreeSortKey
  sortOrder?: TreeSortOrder
  /** 面板宽度也属于界面记忆。 */
  sidebarWidth?: number
  outlineWidth?: number
}

export function emptyUiState(): NotebookUiState {
  return {
    version: 2,
    openPaths: [],
    activePath: '',
    cursor: {},
    scroll: {},
    outlineCollapsed: {},
  }
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function normalizeNumberRecord(value: unknown): Record<string, number> {
  const result: Record<string, number> = {}
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'number' && Number.isFinite(item)) result[key] = item
    }
  }
  return result
}

function normalizeStringArrayRecord(value: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key) result[key] = normalizeStringArray(item)
    }
  }
  return result
}

export function normalizeUiState(input: unknown): NotebookUiState {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    version: 2,
    openPaths: normalizeStringArray(record.openPaths),
    activePath: typeof record.activePath === 'string' ? record.activePath : '',
    cursor: normalizeNumberRecord(record.cursor),
    ...(record.scroll && typeof record.scroll === 'object'
      ? { scroll: normalizeNumberRecord(record.scroll) }
      : {}),
    treeExpanded: Array.isArray(record.treeExpanded)
      ? normalizeStringArray(record.treeExpanded)
      : undefined,
    ...(record.sortKey === 'created' ||
    record.sortKey === 'modified' ||
    record.sortKey === 'name'
      ? { sortKey: record.sortKey }
      : {}),
    ...(record.sortOrder === 'asc' || record.sortOrder === 'desc'
      ? { sortOrder: record.sortOrder }
      : {}),
    outlineCollapsed: normalizeStringArrayRecord(record.outlineCollapsed),
    sidebarWidth:
      typeof record.sidebarWidth === 'number' && Number.isFinite(record.sidebarWidth)
        ? record.sidebarWidth
        : undefined,
    outlineWidth:
      typeof record.outlineWidth === 'number' && Number.isFinite(record.outlineWidth)
        ? record.outlineWidth
        : undefined,
  }
}

export interface LoadedNotebookUiState extends NotebookUiState {
  /** 旧版文件没有 version，需要按新的默认折叠策略迁移一次。 */
  legacyVersion: boolean
}

export async function loadNotebookUiState(
  root: string,
): Promise<LoadedNotebookUiState | null> {
  try {
    const raw = await readWorkspaceFile(root, UI_STATE_PATH)
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      ...normalizeUiState(parsed),
      legacyVersion: parsed.version !== 2,
    }
  } catch {
    return null
  }
}

export async function saveNotebookUiState(
  root: string,
  state: NotebookUiState,
): Promise<void> {
  await writeWorkspaceFile(
    root,
    UI_STATE_PATH,
    `${JSON.stringify(state, null, 2)}\n`,
  )
}
