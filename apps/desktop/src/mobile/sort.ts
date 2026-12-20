/**
 * 文件目录的排序规则。
 *
 * 三种键（名称 / 创建时间 / 修改时间）× 两个方向，和桌面端文件树一致，
 * 但这里单独实现：桌面端那份是给 ISO 字符串用的，移动端的 created/modified
 * 是 Rust 扫描返回的毫秒时间戳。
 */
export type SortKey = 'created' | 'modified' | 'name'
export type SortOrder = 'asc' | 'desc'

export interface SortState {
  key: SortKey
  order: SortOrder
}

/** 默认和桌面端一样：创建日期倒序（新的在上面）。 */
export const DEFAULT_SORT: SortState = { key: 'created', order: 'desc' }

export const SORT_KEY_LABELS: Record<SortKey, string> = {
  created: '创建时间',
  modified: '修改时间',
  name: '名称',
}

export const SORT_ORDER_LABELS: Record<SortOrder, string> = {
  asc: '升序',
  desc: '降序',
}

export function isSortKey(value: unknown): value is SortKey {
  return value === 'created' || value === 'modified' || value === 'name'
}

export function isSortOrder(value: unknown): value is SortOrder {
  return value === 'asc' || value === 'desc'
}

interface Sortable {
  title: string
  /** 毫秒时间戳 */
  created: number
  modified: number
}

function byName(a: Sortable, b: Sortable): number {
  return a.title.localeCompare(b.title, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
}

/**
 * 同一个父节点下，文件夹和笔记用同一个键排序（和桌面端一致）。
 * 时间相同时按名称兜底，保证顺序稳定、不会每次渲染都跳。
 */
export function compareEntries(a: Sortable, b: Sortable, sort: SortState): number {
  if (sort.key === 'name') {
    const diff = byName(a, b)
    return sort.order === 'asc' ? diff : -diff
  }
  const left = sort.key === 'created' ? a.created : a.modified
  const right = sort.key === 'created' ? b.created : b.modified
  if (left !== right) {
    const diff = left - right
    return sort.order === 'asc' ? diff : -diff
  }
  return byName(a, b)
}

/** 只排一层平铺列表；层内的父子关系由 NoteTree 建树时决定。 */
export function sortEntries<T extends Sortable>(items: T[], sort: SortState): T[] {
  return [...items].sort((a, b) => compareEntries(a, b, sort))
}
