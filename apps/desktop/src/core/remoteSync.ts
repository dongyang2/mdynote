/** 本地超过这个时间没有增量（没有编辑）时，磁盘上的远端版本直接采用，不再弹冲突。 */
export const REMOTE_IDLE_ADOPT_MS = 10 * 60 * 1000

/**
 * 远端（磁盘）内容变化时，是否可以直接用远端版本覆盖编辑器：
 * - 有未保存的本地改动 → 不能（交给保存时的冲突流程）；
 * - 最近 10 分钟内有本地编辑 → 不能（避免吞掉刚打的字）；
 * - 否则（闲置）→ 可以。
 */
export function shouldAdoptRemote(input: {
  dirty: boolean
  lastLocalEditAt: number
  now: number
}): boolean {
  if (input.dirty) return false
  if (!input.lastLocalEditAt) return true
  return input.now - input.lastLocalEditAt >= REMOTE_IDLE_ADOPT_MS
}
