import { describe, expect, it } from 'vitest'
import {
  emptyMeta,
  metaEntriesEqual,
  normalizeMeta,
  readMetaUpdateFromText,
  touchMetaUpdate,
  updateMetaIfChanged,
  type NotebookMeta,
} from './meta'

const note = (path: string, modified = 'm') => ({ path, created: 'c', modified, title: path })
function meta(update: number, notes = [note('a.md')]): NotebookMeta {
  return { version: 1, update, folders: [], notes }
}

describe('meta 版本时间', () => {
  it('读取顶层 update，缺失或损坏时为 0/undefined', () => {
    expect(normalizeMeta({ version: 1, update: 123, folders: [], notes: [] }).update).toBe(123)
    expect(normalizeMeta({ version: 1, folders: [], notes: [] }).update).toBe(0)
    expect(emptyMeta().update).toBe(0)
    expect(readMetaUpdateFromText('version: 1\nupdate: 42\nfolders: []\nnotes: []\n')).toBe(42)
    expect(readMetaUpdateFromText('version: 1\nfolders: []\nnotes: []\n')).toBeUndefined()
    expect(readMetaUpdateFromText('version: 1\nupdate: 0\nfolders: []\nnotes: []\n')).toBeUndefined()
    expect(readMetaUpdateFromText('{')).toBeUndefined()
  })

  it('entries 相同（含仅顺序变化）时保留旧 update，entries 变化才推进', () => {
    const before = meta(100, [note('a.md'), note('b.md')])
    const reordered = { ...meta(999, [note('b.md'), note('a.md')]) }
    expect(metaEntriesEqual(before, reordered)).toBe(true)
    expect(updateMetaIfChanged(before, reordered, 50).update).toBe(100)

    const changed = meta(100, [note('a.md', 'new'), note('b.md')])
    expect(metaEntriesEqual(before, changed)).toBe(false)
    expect(updateMetaIfChanged(before, changed, 50).update).toBe(101)
    expect(updateMetaIfChanged(before, changed, 200).update).toBe(200)
  })

  it('touchMetaUpdate 即使时钟回退也保持同一设备单调递增', () => {
    expect(touchMetaUpdate(meta(100), 50).update).toBe(101)
    expect(touchMetaUpdate(meta(100), 200).update).toBe(200)
  })
})
