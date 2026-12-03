import { describe, expect, it } from 'vitest'
import { entryToItem, notebookItems, notebookItemsWithMeta } from './notebookMapping'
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
      version: 1,
      folders: [],
      notes: [
        {
          path: '随笔/第一篇.md',
          created: '2019-03-14',
          modified: '2019-03-15T00:00:00Z',
          title: '旧标题',
        },
      ],
    })
    expect(result.items[0].created).toBe('2019-03-14T00:00:00+08:00')
    expect(result.items[0].title).toBe('旧标题')
    expect(result.items[1].title).toBe('0000.txt')
    expect(result.meta.notes).toHaveLength(2)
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
      version: 1,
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
      version: 1,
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
      version: 1,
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
      version: 1,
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
