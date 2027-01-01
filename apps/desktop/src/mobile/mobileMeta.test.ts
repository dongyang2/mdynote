import { describe, expect, it } from 'vitest'
import {
  mergeEntriesWithMeta,
  removeMetaPath,
  remapMetaPaths,
  updateMetaNoteContent,
} from './mobileMeta'
import type { Entry } from './NoteTree'

const entry = (patch: Partial<Entry>): Entry => ({
  path: 'a.md',
  name: 'a.md',
  title: 'a',
  kind: 'note',
  id: null,
  created: 0,
  modified: 0,
  ...patch,
})

describe('移动端 meta.yaml 合并', () => {
  it('安卓扫描时间全是 0 时，沿用 meta 里的 created / modified', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [],
      notes: [{ path: 'a.md', created: '2024-01-02T03:04:05+08:00', modified: '2024-02-03T04:05:06+08:00', contentHash: 'hash-a', title: 'A' }],
    }
    const merged = mergeEntriesWithMeta([entry({ path: 'a.md', title: 'a' })], meta)
    expect(merged.entries[0].created).toBe(Date.parse('2024-01-02T03:04:05+08:00'))
    expect(merged.entries[0].modified).toBe(Date.parse('2024-02-03T04:05:06+08:00'))
    // 标题以扫描结果为准：重命名后文件名变了，不能被旧 meta 的标题盖住
    expect(merged.entries[0].title).toBe('a')
    expect(merged.meta.notes[0].title).toBe('a')
    expect(merged.meta.notes[0].created).toBe('2024-01-02T03:04:05+08:00')
    expect(merged.meta.notes[0].contentHash).toBe('hash-a')
  })

  it('笔记头 modified 更新时采用较新的时间', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [],
      notes: [{ path: 'a.md', created: 'c', modified: '2026-12-25T13:00:00+08:00', title: 'a' }],
    }
    const merged = mergeEntriesWithMeta(
      [entry({ path: 'a.md', headerModified: '2026-12-25T14:00:00+08:00' })],
      meta,
    )
    expect(merged.meta.notes[0].modified).toBe('2026-12-25T14:00:00+08:00')
  })

  it('已有记录保留 meta 的 modified，不被扫描到的文件时间盖住', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [],
      notes: [{ path: 'a.md', created: '2024-01-02T03:04:05+08:00', modified: '2024-02-03T04:05:06+08:00', title: 'A' }],
    }
    const merged = mergeEntriesWithMeta(
      [entry({ path: 'a.md', modified: Date.UTC(2025, 0, 2) })],
      meta,
    )
    expect(merged.entries[0].modified).toBe(Date.parse('2024-02-03T04:05:06+08:00'))
    expect(merged.meta.notes[0].modified).toBe('2024-02-03T04:05:06+08:00')
  })

  it('新条目补上「现在」，并且写进 meta', () => {
    const merged = mergeEntriesWithMeta([entry({ path: 'new.md' })], {
      version: 1, update: 0,
      folders: [],
      notes: [],
    })
    expect(merged.meta.notes).toHaveLength(1)
    expect(merged.meta.notes[0].created).toMatch(/\+\d{2}:00$/)
    expect(merged.entries[0].created).toBeGreaterThan(0)
    expect(merged.meta.update).toBeGreaterThan(0)
  })

  it('附件（kind=file）不进 meta，时间保持 0', () => {
    const merged = mergeEntriesWithMeta(
      [entry({ path: 'doc.pdf', name: 'doc.pdf', title: 'doc.pdf', kind: 'file' })],
      { version: 1, update: 0, folders: [], notes: [] },
    )
    expect(merged.meta.notes).toEqual([])
    expect(merged.meta.folders).toEqual([])
    expect(merged.entries[0].created).toBe(0)
  })

  it('文件夹按路径继承旧记录，并且保留 meta 里的 id', () => {
    const merged = mergeEntriesWithMeta([entry({ path: '论文', name: '论文', title: '论文', kind: 'folder' })], {
      version: 1, update: 0,
      folders: [{ id: 'f-1', path: '论文', created: '2023-05-06T07:08:09+08:00', modified: '2023-05-06T07:08:09+08:00', title: '论文' }],
      notes: [],
    })
    expect(merged.entries[0].created).toBe(Date.parse('2023-05-06T07:08:09+08:00'))
    expect(merged.meta.folders[0].id).toBe('f-1')
  })

  it('重命名/移动后路径跟着改（含目录下的子孙）', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [{ path: '论文', created: 'c', modified: 'm' }],
      notes: [{ path: '论文/a.md', created: 'c', modified: 'm' }, { path: 'b.md', created: 'c', modified: 'm' }],
    }
    const next = remapMetaPaths(meta, '论文', '研究')
    expect(next.folders[0].path).toBe('研究')
    expect(next.notes.map((entry) => entry.path)).toEqual(['研究/a.md', 'b.md'])
    expect(next.update).toBeGreaterThan(0)
  })

  it('删除目录时连同子条目一起从 meta 移除', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [{ path: '论文', created: 'c', modified: 'm' }],
      notes: [{ path: '论文/a.md', created: 'c', modified: 'm' }, { path: 'b.md', created: 'c', modified: 'm' }],
    }
    const next = removeMetaPath(meta, '论文')
    expect(next.folders).toEqual([])
    expect(next.notes.map((entry) => entry.path)).toEqual(['b.md'])
    expect(next.update).toBeGreaterThan(0)
  })

  it('保存笔记时只有内容 hash 变化才改 modified', () => {
    const meta = {
      version: 1 as const, update: 0,
      folders: [],
      notes: [{ path: 'a.md', created: 'c', modified: 'm', contentHash: 'h1' }],
    }
    expect(updateMetaNoteContent(meta, 'a.md', 'h1', 'now').notes[0]).toMatchObject({
      modified: 'm',
      contentHash: 'h1',
    })
    expect(updateMetaNoteContent(meta, 'a.md', 'h2', 'now').notes[0]).toMatchObject({
      modified: 'now',
      contentHash: 'h2',
    })
    expect(updateMetaNoteContent(meta, 'a.md', 'h2', 'now').update).toBeGreaterThan(0)
    const legacy = {
      version: 1 as const, update: 0,
      folders: [],
      notes: [{ path: 'a.md', created: 'c', modified: 'm' }],
    }
    expect(updateMetaNoteContent(legacy, 'a.md', 'h2', 'now').notes[0]).toMatchObject({
      modified: 'm',
      contentHash: 'h2',
    })
  })
})
