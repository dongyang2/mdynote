import YAML from 'yaml'
import { readImageIndexUpdateFromText } from './imageIndex'
import { readMetaUpdateFromText } from './meta'
import { REMOTE_IDLE_ADOPT_MS } from './remoteSync'

export interface SyncSnapshot {
  original: string
  copy: string
  originalText: string
  copyText: string
  /** 文件的 mtime，Unix 毫秒。0 表示平台无法提供时间。 */
  originalTime: number
  copyTime: number
}

type Decision = 'original' | 'copy' | 'manual'
type Fields = Record<string, unknown>

function object(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('不是对象')
  return value as Fields
}

function key(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw Error('缺少标识')
  return value
}

function yamlObject(text: string): Fields {
  const doc = YAML.parseDocument(text, { stringKeys: true, intAsBigInt: true })
  if (doc.errors.length || doc.warnings.length) throw Error('无效 YAML')
  return object(doc.toJS({ maxAliasCount: 0 }))
}

/** 较旧一方已闲置超过阈值时，由 mtime 较新的一方胜出；无法确定时返回 null。 */
function idleWinner({ originalTime: a, copyTime: b }: SyncSnapshot, now: number): Decision | null {
  if (![a, b, now].every(Number.isFinite) || a <= 0 || b <= 0 || a === b) return null
  if (now - Math.min(a, b) < REMOTE_IDLE_ADOPT_MS) return null
  return a > b ? 'original' : 'copy'
}

function sameText({ originalText: a, copyText: b }: SyncSnapshot): boolean {
  return a === b || a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n')
}

function instantValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime()
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value.trim())
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function markdownParts(text: string) {
  const source = text.replace(/^\uFEFF/, '')
  if (!/^---[ \t]*\n/.test(source)) return { header: '', id: undefined, modified: undefined, body: source }
  const match = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(source)
  if (!match) throw Error('未闭合的 frontmatter')
  const data = match[1].trim() ? yamlObject(match[1]) : {}
  const id = data.id === undefined ? undefined : key(data.id)
  return {
    header: match[0],
    id,
    modified: instantValue(data.modified),
    body: source.slice(match[0].length),
  }
}

/** 双指针判断严格的整行子序列：允许中间插入，但不允许替换、删除、重排。 */
function hasOnlyAddedLines(before: string[], after: string[]): boolean {
  if (before.length >= after.length) return false
  let i = 0
  for (const line of after) {
    if (before[i] === line) i++
  }
  return i === before.length
}

/** meta.yaml 与 images.json 都按顶层 update 取整份最新版本，不进入结构合并。 */
export function isVersionedConfigPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  return normalized === '.mdynote/sync/meta.yaml' || normalized === '.mdynote/sync/images.json'
}

function latestVersionedConfig(snapshot: SyncSnapshot): Decision {
  const readUpdate = /\.json$/i.test(snapshot.original) ? readImageIndexUpdateFromText : readMetaUpdateFromText
  const a = readUpdate(snapshot.originalText)
  const b = readUpdate(snapshot.copyText)
  if (a !== undefined || b !== undefined) {
    const left = a ?? 0
    const right = b ?? 0
    if (left !== right) return left > right ? 'original' : 'copy'
  }
  if (snapshot.originalTime > 0 && snapshot.copyTime > 0 && snapshot.originalTime !== snapshot.copyTime) {
    return snapshot.originalTime > snapshot.copyTime ? 'original' : 'copy'
  }
  return 'original'
}

/** 仅决策，不操作文件。调用方在执行前仍须检查编辑状态和快照是否过期。 */
export function decideSyncConflict(snapshot: SyncSnapshot, now: number): Decision {
  if (isVersionedConfigPath(snapshot.original)) return latestVersionedConfig(snapshot)
  try {
    let a = snapshot.originalText.replace(/\r\n/g, '\n')
    let b = snapshot.copyText.replace(/\r\n/g, '\n')
    if (/\.(md|markdown)$/i.test(snapshot.original)) {
      const left = markdownParts(a)
      const right = markdownParts(b)
      // 新版笔记头里带 modified 时间：两边都有且不同时，整份取较新的版本。
      if (left.modified !== undefined && right.modified !== undefined && left.modified !== right.modified) {
        return left.modified > right.modified ? 'original' : 'copy'
      }
      // 旧笔记没有头内 modified 时退回原有安全规则：
      // ID 不一致或空白版本仍视为不能自动处理的实质性差异。
      if (left.id !== right.id) return 'manual'
      if (!left.body.trim() || !right.body.trim()) {
        return sameText(snapshot) ? 'original' : 'manual'
      }
      const idle = idleWinner(snapshot, now)
      if (idle) return idle
      if (a === b) return 'original'
      if (left.header !== right.header) return 'manual'
      a = left.body
      b = right.body
    } else {
      if (!a.trim() || !b.trim()) return sameText(snapshot) ? 'original' : 'manual'
      const idle = idleWinner(snapshot, now)
      if (idle) return idle
      if (a === b) return 'original'
    }
    const left = a.split('\n')
    const right = b.split('\n')
    if (hasOnlyAddedLines(left, right)) return 'copy'
    if (hasOnlyAddedLines(right, left)) return 'original'
    return 'manual'
  } catch {
    // 相同内容即使带损坏标记也不做任何替换；不同内容交给用户。
    return sameText(snapshot) ? 'original' : 'manual'
  }
}
