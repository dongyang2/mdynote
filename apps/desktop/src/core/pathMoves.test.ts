import { describe, expect, it } from 'vitest'
import { computeStablePathMoves, noteMovePairs, remapUiStatePaths } from './pathMoves'
import type { NotebookData } from './notebook'

const data: NotebookData = {
  root: 'root',
  name: 'root',
  entries: [
    { path: '硬件', name: '硬件', title: '硬件', kind: 'folder', id: 'folder-1', created: 0, modified: 0 },
    { path: '硬件/装机.md', name: '装机.md', title: '装机', kind: 'note', id: 'note-1', created: 0, modified: 0 },
  ],
}
const meta = {
  version: 1 as const, update: 0,
  folders: [
    { id: 'folder-1', path: '电子产品', created: '', modified: '' },
  ],
  notes: [
    { id: 'note-1', path: '电子产品/装机.md', created: '', modified: '' },
  ],
}

describe('stable path moves', () => {
  it('maps old note and folder paths by stable ID', () => {
    const moves = computeStablePathMoves(meta, data)
    expect(moves.note.get('电子产品/装机.md')).toBe('硬件/装机.md')
    expect(moves.folder.get('电子产品')).toBe('硬件')
    expect(noteMovePairs(moves)).toEqual([
      { oldPath: '电子产品/装机.md', newPath: '硬件/装机.md' },
    ])
  })

  it('remaps tabs, cursors, outline and expanded folders together', () => {
    const moves = computeStablePathMoves(meta, data)
    const next = remapUiStatePaths(
      {
        version: 2 as const,
        openPaths: ['电子产品/装机.md'],
        activePath: '电子产品/装机.md',
        cursor: { '电子产品/装机.md': 12 },
        scroll: { '电子产品/装机.md': 80 },
        treeExpanded: ['电子产品'],
        outlineCollapsed: { '电子产品/装机.md': ['h-1'] },
      },
      moves,
    )
    expect(next.openPaths).toEqual(['硬件/装机.md'])
    expect(next.activePath).toBe('硬件/装机.md')
    expect(next.cursor).toEqual({ '硬件/装机.md': 12 })
    expect(next.scroll).toEqual({ '硬件/装机.md': 80 })
    expect(next.treeExpanded).toEqual(['硬件'])
    expect(next.outlineCollapsed).toEqual({ '硬件/装机.md': ['h-1'] })
  })
})
