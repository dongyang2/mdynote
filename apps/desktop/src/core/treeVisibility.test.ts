import { describe, expect, it } from 'vitest'
import { filterTreeItems, isTreeItemVisible } from './treeVisibility'
import type { WorkspaceItem } from './mockWorkspace'

const items: WorkspaceItem[] = [
  { path: 'a', kind: 'folder', title: 'a', created: '', modified: '' },
  { path: 'a/note.md', kind: 'note', title: 'note', created: '', modified: '' },
  { path: 'a/plain.txt', kind: 'note', title: 'plain.txt', created: '', modified: '' },
  { path: 'a/file.pdf', kind: 'file', title: 'file.pdf', created: '', modified: '' },
]

const on = { showNonMarkdownFiles: true, showTxtFiles: true }

describe('tree visibility', () => {
  it('shows everything by default', () => {
    expect(filterTreeItems(items, on).map((item) => item.path)).toEqual([
      'a',
      'a/note.md',
      'a/plain.txt',
      'a/file.pdf',
    ])
  })

  it('hides arbitrary files but keeps txt independently', () => {
    const settings = { showNonMarkdownFiles: false, showTxtFiles: true }
    expect(isTreeItemVisible(items[3], settings)).toBe(false)
    expect(isTreeItemVisible(items[2], settings)).toBe(true)
    expect(isTreeItemVisible(items[1], settings)).toBe(true)
  })

  it('hides txt without hiding other arbitrary files', () => {
    const settings = { showNonMarkdownFiles: true, showTxtFiles: false }
    expect(isTreeItemVisible(items[2], settings)).toBe(false)
    expect(isTreeItemVisible(items[3], settings)).toBe(true)
  })
})
