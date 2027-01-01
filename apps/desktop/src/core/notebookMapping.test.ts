import { describe, expect, it } from 'vitest'
import {
  applyNoteContentHash,
  entryToItem,
  needsMetaWrite,
  notebookItems,
  notebookItemsWithMeta,
} from './notebookMapping'

it('扫描排序和磁盘时间变化不写 meta，路径、增删、ID 和内容指纹变化才写', () => {
  const a = { path: 'a.md', id: '1', created: '2020', modified: '2021' }
  const b = { ...a, path: 'b.md', id: '2' }
  const before = { version: 1 as const, update: 0, notes: [a, b], folders: [] }
  expect(needsMetaWrite(before, { ...before, notes: [b, { ...a, modified: '2026' }] })).toBe(false)
  expect(needsMetaWrite(before, { ...before, notes: [b, { ...a, path: 'c.md' }] })).toBe(true)
  expect(needsMetaWrite(before, { ...before, notes: [b, { ...a, id: '3' }] })).toBe(true)
  expect(needsMetaWrite(before, { ...before, notes: [a] })).toBe(true)
  expect(needsMetaWrite(before, { ...before, notes: [b, { ...a, contentHash: 'h1' }] })).toBe(true)
  expect(needsMetaWrite(before, { ...before, update: 5 })).toBe(true)
  expect(needsMetaWrite(before, { ...before, folders: [{ ...a, path: 'new' }] })).toBe(true)
})

it('内容 hash 不变不推进 modified，hash 改变或未知时按规则处理', () => {
  const item = { path: 'a.md', kind: 'note' as const, title: 'A', created: 'c', modified: 'm', contentHash: 'h1' }
  expect(applyNoteContentHash(item, 'h1', 'h1', 'now')).toMatchObject({ modified: 'm', contentHash: 'h1' })
  expect(applyNoteContentHash(item, 'h1', 'h2', 'now')).toMatchObject({ modified: 'now', contentHash: 'h2' })
  expect(applyNoteContentHash(item, undefined, 'h2', 'now')).toMatchObject({ modified: 'm', contentHash: 'h2' })
})
import type { NotebookData } from './notebook'

const data: NotebookData = {
  root: 'E:\\notes',
  name: 'notes',
  entries: [
    {
      path: '随笔',
      name: '随笔',
      title: '随笔',
      kind: 'folder',
      created: Date.UTC(2020, 0, 1),
      modified: Date.UTC(2020, 0, 2),
    },
    {
      path: '随笔/第一篇.md',
      name: '第一篇.md',
      title: '第一篇',
      kind: 'note',
      created: Date.UTC(2020, 0, 3),
      modified: Date.UTC(2020, 0, 4),
    },
  ],
}

describe('notebookMapping', () => {
  it('maps real entries to tree items', () => {
    expect(notebookItems(data)).toHaveLength(2)
    expect(entryToItem(data.entries[1])).toMatchObject({
      path: '随笔/第一篇.md',
      kind: 'note',
      title: '第一篇',
    })
  })
})

it('shows full suffix for non-markdown notes', async () => {
  const { entryToItem } = await import('./notebookMapping')
  expect(
    entryToItem({
      path: '目录/0000.txt',
      name: '0000.txt',
      title: '0000',
      kind: 'note',
      created: 0,
      modified: 0,
    }).title,
  ).toBe('0000.txt')
})


describe('notebookItemsWithMeta', () => {
  it('uses meta creation dates and titles, and backfills missing entries', () => {
    const data = {
      root: 'root',
      name: 'root',
      entries: [
        {
          path: '随笔/第一篇.md',
          name: '第一篇.md',
          title: '文件标题',
          kind: 'note' as const,
          created: Date.UTC(2024, 5, 1),
          modified: Date.UTC(2024, 5, 2),
        },
        {
          path: '随笔/0000.txt',
          name: '0000.txt',
          title: '0000',
          kind: 'note' as const,
          created: Date.UTC(2024, 5, 3),
          modified: Date.UTC(2024, 5, 3),
        },
      ],
    }
    const result = notebookItemsWithMeta(data, {
      version: 1, update: 0,
      folders: [],
      notes: [
        {
          path: '随笔/第一篇.md',
          created: '2019-03-14',
          modified: '2019-03-15T00:00:00Z',
          contentHash: 'hash-first',
          title: '旧标题',
        },
      ],
    })
    expect(result.items[0].created).toBe('2019-03-14T00:00:00+08:00')
    expect(result.items[0].modified).toBe('2019-03-15T08:00:00+08:00')
    expect(result.items[0].contentHash).toBe('hash-first')
    expect(result.items[0].title).toBe('旧标题')
    expect(result.items[1].title).toBe('0000.txt')
    expect(result.items[1].contentHash).toBeUndefined()
    expect(result.meta.notes[0].contentHash).toBe('hash-first')
    expect(result.meta.notes[1].contentHash).toBeUndefined()
    expect(result.meta.notes).toHaveLength(2)
    expect(result.meta.update).toBeGreaterThan(0)
  })

  it('adopts a newer header modified into meta, and keeps headerModified on items', () => {
    const entry = {
      path: 'a.md',
      name: 'a.md',
      title: 'A',
      kind: 'note' as const,
      headerModified: '2026-12-25T14:00:00+08:00',
      created: Date.UTC(2026, 11, 25),
      modified: Date.UTC(2026, 11, 25),
    }
    expect(entryToItem(entry).headerModified).toBe('2026-12-25T14:00:00+08:00')
    const result = notebookItemsWithMeta(
      { root: 'root', name: 'root', entries: [entry] },
      {
        version: 1, update: 0, folders: [],
        notes: [{
          path: 'a.md',
          title: 'A',
          created: '2026-12-25T13:00:00+08:00',
          modified: '2026-12-25T13:00:00+08:00',
        }],
      },
    )
    expect(result.items[0].modified).toBe('2026-12-25T14:00:00+08:00')
    expect(result.meta.notes[0].modified).toBe('2026-12-25T14:00:00+08:00')
    expect(result.meta.update).toBeGreaterThan(0)
  })
})

describe('unsupported files', () => {
  it('maps arbitrary files with full names and keeps them out of meta', () => {
    const data = {
      root: 'root',
      name: 'root',
      entries: [
        {
          path: '附件/资料.pdf',
          name: '资料.pdf',
          title: '资料.pdf',
          kind: 'file' as const,
          created: Date.UTC(2024, 5, 1),
          modified: Date.UTC(2024, 5, 2),
        },
      ],
    }
    const result = notebookItemsWithMeta(data, {
      version: 1, update: 0,
      folders: [],
      notes: [],
    })
    expect(result.items[0]).toMatchObject({
      path: '附件/资料.pdf',
      kind: 'file',
      title: '资料.pdf',
    })
    expect(result.meta.notes).toHaveLength(0)
  })
})

describe('stable IDs', () => {
  it('recovers creation date when a note moved to a new path', () => {
    const data = {
      root: 'root',
      name: 'root',
      entries: [
        {
          path: '新目录/笔记.md',
          name: '笔记.md',
          title: '笔记',
          kind: 'note' as const,
          id: 'note-1',
          created: Date.UTC(2025, 0, 2),
          modified: Date.UTC(2025, 0, 3),
        },
      ],
    }
    const result = notebookItemsWithMeta(data, {
      version: 1, update: 0,
      folders: [],
      notes: [
        {
          id: 'note-1',
          path: '旧目录/笔记.md',
          created: '2020-01-01T00:00:00+08:00',
          modified: '2024-01-01T00:00:00+08:00',
          title: '旧标题',
        },
      ],
    })
    expect(result.items[0].created).toBe('2020-01-01T00:00:00+08:00')
    expect(result.items[0].title).toBe('旧标题')
    expect(result.meta.notes[0]).toMatchObject({
      id: 'note-1',
      path: '新目录/笔记.md',
    })
  })

  it('recovers a moved folder by its folder ID', () => {
    const data = {
      root: 'root',
      name: 'root',
      entries: [
        {
          path: 'B/文件夹',
          name: '文件夹',
          title: '文件夹',
          kind: 'folder' as const,
          id: 'folder-1',
          created: Date.UTC(2025, 0, 2),
          modified: Date.UTC(2025, 0, 3),
        },
      ],
    }
    const result = notebookItemsWithMeta(data, {
      version: 1, update: 0,
      folders: [
        {
          id: 'folder-1',
          path: 'A/文件夹',
          created: '2021-02-03T00:00:00+08:00',
          modified: '2024-01-01T00:00:00+08:00',
        },
      ],
      notes: [],
    })
    expect(result.items[0].created).toBe('2021-02-03T00:00:00+08:00')
    expect(result.meta.folders[0].path).toBe('B/文件夹')
  })
})

  it('keeps a folder meta id when its marker is temporarily disabled', () => {
    const data = {
      root: 'root',
      name: 'root',
      entries: [
        {
          path: 'A',
          name: 'A',
          title: 'A',
          kind: 'folder' as const,
          id: null,
          created: Date.UTC(2025, 0, 2),
          modified: Date.UTC(2025, 0, 3),
        },
      ],
    }
    const result = notebookItemsWithMeta(data, {
      version: 1, update: 0,
      folders: [
        {
          id: 'folder-1',
          path: 'A',
          created: '2021-02-03T00:00:00+08:00',
          modified: '2024-01-01T00:00:00+08:00',
        },
      ],
      notes: [],
    })
    expect(result.items[0].id).toBe('folder-1')
    expect(result.items[0].created).toBe('2021-02-03T00:00:00+08:00')
    expect(result.meta.folders[0].id).toBe('folder-1')
  })
