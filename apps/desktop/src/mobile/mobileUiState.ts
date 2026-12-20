/**
 * 移动端自己的界面记忆。
 *
 * 刻意不和桌面端共用 `.mdynote/local/ui-state.json`：
 * - 桌面端那份还存着打开的标签、光标、滚动位置、面板宽度，移动端一个都不需要；
 * - 手机端整份重写文件时会把不认识的字段丢掉，共用就等于单方面裁剪桌面端的数据。
 * 所以手机单独一份 `ui-state-mobile.json`，格式也只管自己这两件事。
 */
import { readWorkspaceFile, writeWorkspaceFile } from '../core/notebook'
import { isSortKey, isSortOrder } from './sort'
import type { SortKey, SortOrder } from './sort'

export const MOBILE_UI_STATE_PATH = '.mdynote/local/ui-state-mobile.json'

export interface MobileUiState {
  version: 1
  /** 展开的文件夹相对路径。缺省/空数组 = 全部折叠（默认），有值才是展开的那些。 */
  treeExpanded?: string[]
  /** 每篇笔记的大纲折叠项，key 是笔记相对路径，value 是折叠的标题 id。没有这篇的记录 = 默认全折叠。 */
  outlineCollapsed: Record<string, string[]>
  /** 文件目录的排序方式。缺省时用 sort.ts 里的默认值。 */
  sortKey?: SortKey
  sortOrder?: SortOrder
  /** 上次打开的那篇笔记，启动时直接恢复到它的浏览位置。 */
  activePath?: string
  /** 每篇笔记的光标位置（ProseMirror 的 selection.from）。 */
  cursor?: Record<string, number>
  /** 每篇笔记的滚动位置（window.scrollY）。 */
  scroll?: Record<string, number>
}

export function emptyMobileUiState(): MobileUiState {
  return { version: 1, outlineCollapsed: {} }
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function toNumberRecord(value: unknown): Record<string, number> {
  const result: Record<string, number> = {}
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'number' && Number.isFinite(item)) result[key] = item
    }
  }
  return result
}

function toStringArrayRecord(value: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key) result[key] = toStringArray(item)
    }
  }
  return result
}

/** 容错：文件被人手改过、字段类型不对时退回默认值，别让界面起不来。 */
export function normalizeMobileUiState(input: unknown): MobileUiState {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    version: 1,
    ...(Array.isArray(record.treeExpanded)
      ? { treeExpanded: toStringArray(record.treeExpanded) }
      : {}),
    outlineCollapsed: toStringArrayRecord(record.outlineCollapsed),
    ...(isSortKey(record.sortKey) ? { sortKey: record.sortKey } : {}),
    ...(isSortOrder(record.sortOrder) ? { sortOrder: record.sortOrder } : {}),
    ...(typeof record.activePath === 'string' ? { activePath: record.activePath } : {}),
    ...(record.cursor && typeof record.cursor === 'object'
      ? { cursor: toNumberRecord(record.cursor) }
      : {}),
    ...(record.scroll && typeof record.scroll === 'object'
      ? { scroll: toNumberRecord(record.scroll) }
      : {}),
  }
}

export async function loadMobileUiState(root: string): Promise<MobileUiState | null> {
  try {
    const raw = await readWorkspaceFile(root, MOBILE_UI_STATE_PATH)
    return normalizeMobileUiState(JSON.parse(raw))
  } catch {
    return null
  }
}

export async function saveMobileUiState(root: string, state: MobileUiState): Promise<void> {
  await writeWorkspaceFile(root, MOBILE_UI_STATE_PATH, `${JSON.stringify(state, null, 2)}\n`)
}
