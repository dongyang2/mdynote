import { decideSyncConflict, isVersionedConfigPath, type SyncSnapshot } from './syncConflict'

export type Keep = 'original' | 'copy'
export interface SyncAccess {
  read: (copy: string) => Promise<SyncSnapshot>
  resolve: (snapshot: SyncSnapshot, keep: Keep) => Promise<void>
  choose: (snapshot: SyncSnapshot) => Promise<Keep | 'later'>
  safe: (snapshot: SyncSnapshot) => boolean
  warn: (copy: string, error: unknown) => void
  /** 原文件不存在时保留副本，不自动处理；只有原文件存在才比较内容。 */
  sourceExists: (original: string, copy: string) => Promise<boolean>
}

// 多个副本不能按扫描顺序淘汰。仅当某个版本对所有其他版本都胜出时自动选它。
function winner(group: SyncSnapshot[], now: number): number | null {
  const base = group[0]
  const versions = [{ copyText: base.originalText, copyTime: base.originalTime }, ...group]
  function wins(i: number, j: number) {
    const a = versions[i], b = versions[j]
    return decideSyncConflict({ ...base, originalText: a.copyText, originalTime: a.copyTime,
      copyText: b.copyText, copyTime: b.copyTime }, now) === 'original'
  }
  let candidate = 0
  for (let i = 1; i < versions.length; i++) {
    if (wins(i, candidate) && !wins(candidate, i)) candidate = i
  }
  return versions.every((_, i) => i === candidate || wins(candidate, i)) ? candidate - 1 : null
}

export function originalName(path: string) {
  return path.replace(/\.sync-conflict-\d{8}-\d{6}-[a-z0-9]{7}(?=\.[^./]+$)/i, '')
}

export async function processSyncCopies(copies: string[], access: SyncAccess) {
  const changed = new Set<string>()
  const pending = new Set<string>()
  const groups = new Map<string, string[]>()
  for (const copy of new Set(copies)) {
    // 文件名由后端严格识别。这里只用于分组，绝不据此构造写入目标。
    const name = originalName(copy)
    const group = groups.get(name) ?? []
    group.push(copy)
    groups.set(name, group)
  }
  for (const [name, paths] of groups) {
    try {
      // 原件缺失时不比较、不提示、不替换，保留副本等待原件恢复或下一步保存。
      if (!(await access.sourceExists(name, paths[0]))) {
        pending.add(name)
        continue
      }
      const group: SyncSnapshot[] = []
      for (const path of paths.sort()) {
        const snapshot = await access.read(path)
        if (snapshot.original !== name || snapshot.copy !== path || (group.length &&
          (snapshot.originalTime !== group[0].originalTime || snapshot.originalText !== group[0].originalText))) {
          throw Error('文件在比较期间已变化，请刷新后重试')
        }
        group.push(snapshot)
      }
      const best = group.length > 1 ? winner(group, Date.now()) : null
      if (best !== null && best >= 0) group.unshift(...group.splice(best, 1))
      let replaced = false
      for (const initial of group) {
        const snapshot = replaced ? await access.read(initial.copy) : initial
        if (!access.safe(snapshot)) { pending.add(name); break }
        const isConfig = isVersionedConfigPath(name)
        const decision = decideSyncConflict(snapshot, Date.now())
        // meta.yaml / images.json 只按 update 取最新整份，永远不询问用户。
        // 其他文件无一致赢家时只自动清理完全相同的副本，其余逐一呈现给用户。
        const needsChoice = decision === 'manual' || (!isConfig && group.length > 1 && best === null &&
          snapshot.originalText !== snapshot.copyText)
        let keep: Keep | 'later'
        if (!isConfig && needsChoice) {
          keep = await access.choose(snapshot)
        } else {
          keep = decision === 'manual' ? 'original' : decision
        }
        if (keep === 'later' || !access.safe(snapshot)) { pending.add(name); break }
        await access.resolve(snapshot, keep)
        if (keep === 'copy') {
          changed.add(name)
          replaced = true
        }
      }
    } catch (error) {
      pending.add(name)
      access.warn(name, error)
    }
  }
  return { changed, pending }
}
