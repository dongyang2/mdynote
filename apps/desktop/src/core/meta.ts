import YAML from 'yaml'
import { normalizeBeijingInstant } from './time'
import { readWorkspaceFile, writeWorkspaceFile } from './notebook'

export const META_PATH = '.mdynote/sync/meta.yaml'

export interface MetaEntry {
  path: string
  created: string
  modified: string
  title?: string
}

export interface NotebookMeta {
  version: 1
  folders: MetaEntry[]
  notes: MetaEntry[]
}

export function emptyMeta(): NotebookMeta {
  return { version: 1, folders: [], notes: [] }
}

export function normalizeInstant(value: unknown): string {
  return normalizeBeijingInstant(value)
}

function normalizeEntries(input: unknown): MetaEntry[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      path: typeof item.path === 'string' ? item.path : '',
      created: normalizeInstant(item.created),
      modified: normalizeInstant(item.modified),
      title: typeof item.title === 'string' && item.title ? item.title : undefined,
    }))
    .filter((item) => item.path !== '')
}

export function normalizeMeta(input: unknown): NotebookMeta {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    version: 1,
    folders: normalizeEntries(record.folders),
    notes: normalizeEntries(record.notes),
  }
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
      folders: meta.folders,
      notes: meta.notes,
    },
    { lineWidth: 0 },
  )
  const header =
    '# mdynote 笔记区元数据：path 是相对笔记区的 POSIX 路径，created 可手改。\n' +
    '# 请把这个文件一起同步，创建日期才能跨设备保持一致。\n'
  await writeWorkspaceFile(root, META_PATH, header + body)
}
