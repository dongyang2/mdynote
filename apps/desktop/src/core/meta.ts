import YAML from 'yaml'
import { normalizeBeijingInstant } from './time'
import { readWorkspaceFile, writeWorkspaceFile } from './notebook'

export const META_PATH = '.mdynote/sync/meta.yaml'

export interface MetaEntry {
  /** 稳定 ID：Markdown 存在 frontmatter，文件夹存在 .mdynote-id。 */
  id?: string
  path: string
  created: string
  modified: string
  title?: string
  /** 笔记内容规范化后的 SHA-256；只在内容版本变化时更新。 */
  contentHash?: string
}

export interface NotebookMeta {
  version: 1
  /** meta 自身的版本时间，Unix 毫秒。仅在 entries 实际变化时推进。 */
  update: number
  folders: MetaEntry[]
  notes: MetaEntry[]
}

export function emptyMeta(): NotebookMeta {
  return { version: 1, update: 0, folders: [], notes: [] }
}

export function normalizeInstant(value: unknown): string {
  return normalizeBeijingInstant(value)
}

function normalizeEntries(input: unknown): MetaEntry[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : undefined,
      path: typeof item.path === 'string' ? item.path : '',
      created: normalizeInstant(item.created),
      modified: normalizeInstant(item.modified),
      title: typeof item.title === 'string' && item.title ? item.title : undefined,
      contentHash:
        typeof item.contentHash === 'string' && item.contentHash
          ? item.contentHash
          : undefined,
    }))
    .filter((item) => item.path !== '')
}

function normalizeUpdate(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0
}

export function normalizeMeta(input: unknown): NotebookMeta {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    version: 1,
    update: normalizeUpdate(record.update),
    folders: normalizeEntries(record.folders),
    notes: normalizeEntries(record.notes),
  }
}

/** 从 meta 文本读取顶层 update；缺失、为 0 或损坏都返回 undefined。 */
export function readMetaUpdateFromText(text: string): number | undefined {
  try {
    const parsed = YAML.parse(text.replace(/^\uFEFF/, ''))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const update = normalizeUpdate((parsed as Record<string, unknown>).update)
    return update > 0 ? update : undefined
  } catch {
    return undefined
  }
}

function entrySignature(entry: MetaEntry): string {
  return JSON.stringify([
    entry.id ?? null,
    entry.path,
    entry.created,
    entry.modified,
    entry.title ?? null,
    entry.contentHash ?? null,
  ])
}

function entriesEqual(a: MetaEntry[], b: MetaEntry[]): boolean {
  if (a.length !== b.length) return false
  const counts = new Map<string, number>()
  for (const entry of a) {
    const signature = entrySignature(entry)
    counts.set(signature, (counts.get(signature) ?? 0) + 1)
  }
  for (const entry of b) {
    const signature = entrySignature(entry)
    const count = counts.get(signature)
    if (!count) return false
    if (count === 1) counts.delete(signature)
    else counts.set(signature, count - 1)
  }
  return counts.size === 0
}

/** 只比较 entries，不比较 update；条目顺序不影响结果。 */
export function metaEntriesEqual(a: NotebookMeta, b: NotebookMeta): boolean {
  return entriesEqual(a.folders, b.folders) && entriesEqual(a.notes, b.notes)
}

/** update_meta：推进 meta 版本时间，同一设备内严格递增。 */
export function touchMetaUpdate(meta: NotebookMeta, now = Date.now()): NotebookMeta {
  return { ...meta, update: Math.max(Math.trunc(now), meta.update + 1) }
}

/** entries 真的变了才调用 update_meta；否则保留原来的 update。 */
export function updateMetaIfChanged(
  previous: NotebookMeta,
  next: NotebookMeta,
  now = Date.now(),
): NotebookMeta {
  if (metaEntriesEqual(previous, next)) return { ...next, update: previous.update }
  return touchMetaUpdate({ ...next, update: previous.update }, now)
}

export async function loadNotebookMeta(root: string): Promise<NotebookMeta> {
  try {
    const raw = await readWorkspaceFile(root, META_PATH)
    return normalizeMeta(YAML.parse(raw))
  } catch {
    return emptyMeta()
  }
}

export async function saveNotebookMeta(root: string, meta: NotebookMeta): Promise<void> {
  const body = YAML.stringify(
    {
      version: 1,
      update: meta.update,
      folders: meta.folders,
      notes: meta.notes,
    },
    { lineWidth: 0 },
  )
  const header =
    '# mdynote 笔记区元数据：id 是稳定标识，path 是相对笔记区的 POSIX 路径。\n' +
    '# update 是 meta 自身的版本时间（Unix 毫秒），仅在 entries 变化时推进。\n' +
    '# 请把这个文件一起同步，创建日期才能跨设备保持一致。\n'
  await writeWorkspaceFile(root, META_PATH, header + body)
}
