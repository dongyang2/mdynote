import { describe, expect, it } from 'vitest'
import {
  ancestorFolders,
  autoExpandedToCollapse,
  fileNameOf,
  hasPathConflict,
  nextNotePath,
  parentFolderOf,
  resolveMoveDrop,
  renameDraftFromPath,
  resolveNoteDrop,
  withAncestorFolders,
} from './treeMove'
import type { WorkspaceItem } from './mockWorkspace'

const items: WorkspaceItem[] = [
  { path: '随笔', kind: 'folder', title: '随笔', created: '', modified: '' },
  {
    path: '随笔/第一篇.md',
    kind: 'note',
    title: '第一篇',
    created: '',
    modified: '',
  },
  { path: '归档', kind: 'folder', title: '归档', created: '', modified: '' },
  {
    path: '归档/旧项目.md',
    kind: 'note',
    title: '旧项目',
    created: '',
    modified: '',
  },
  { path: '随手记.md', kind: 'note', title: '随手记', created: '', modified: '' },
]

describe('treeMove', () => {
  it('splits folders and file names', () => {
    expect(parentFolderOf('a/b/note.md')).toBe('a/b')
    expect(parentFolderOf('note.md')).toBe('')
    expect(fileNameOf('a/b/note.md')).toBe('note.md')
    expect(fileNameOf('note.md')).toBe('note.md')
  })

  it('lists ancestor folders from root to direct parent', () => {
    expect(ancestorFolders('a/b/c.md')).toEqual(['a', 'a/b'])
    expect(ancestorFolders('随笔/第一篇.md')).toEqual(['随笔'])
    expect(ancestorFolders('随手记.md')).toEqual([])
    expect(ancestorFolders('')).toEqual([])
  })

  it('keeps auto-expanded folders that contain the drop target', () => {
    expect(
      autoExpandedToCollapse(['a', 'a/b'], 'a/b/c'),
    ).toEqual([])
    expect(autoExpandedToCollapse(['a', 'a/b'], 'a')).toEqual(['a/b'])
    expect(autoExpandedToCollapse(['a', 'a/b'], 'a2')).toEqual(['a', 'a/b'])
    expect(autoExpandedToCollapse(['a'], 'ab')).toEqual(['a'])
  })

  it('collapses all auto-expanded folders when the drop is cancelled or outside', () => {
    expect(autoExpandedToCollapse(['a', 'a/b'], null)).toEqual(['a', 'a/b'])
    expect(autoExpandedToCollapse(['a'], '')).toEqual(['a'])
    expect(autoExpandedToCollapse([], 'a')).toEqual([])
  })

  it('drops onto a folder row into that folder', () => {
    expect(resolveNoteDrop('随笔/第一篇.md', { kind: 'folder', path: '归档' })).toEqual({
      folder: '归档',
      allowed: true,
    })
  })

  it('drops onto a note row into the note parent folder', () => {
    expect(
      resolveNoteDrop('随笔/第一篇.md', { kind: 'note', path: '归档/旧项目.md' }),
    ).toEqual({ folder: '归档', allowed: true })
  })

  it('drops on blank tree area into the notebook root', () => {
    expect(resolveNoteDrop('随笔/第一篇.md', { kind: 'root' })).toEqual({
      folder: '',
      allowed: true,
    })
  })

  it('rejects dropping back into the current folder', () => {
    expect(
      resolveNoteDrop('随笔/第一篇.md', { kind: 'folder', path: '随笔' }),
    ).toEqual({ folder: '随笔', allowed: false })
    expect(
      resolveNoteDrop('随笔/第一篇.md', { kind: 'note', path: '随笔/第一篇.md' }),
    ).toEqual({ folder: '随笔', allowed: false })
    expect(resolveNoteDrop('随手记.md', { kind: 'root' })).toEqual({
      folder: '',
      allowed: false,
    })
  })

  it('builds the moved path and detects same-name conflicts', () => {
    expect(nextNotePath('随笔/第一篇.md', '归档')).toBe('归档/第一篇.md')
    expect(nextNotePath('随笔/第一篇.md', '')).toBe('第一篇.md')
    expect(hasPathConflict(items, '随笔/第一篇.md', '归档/第一篇.md')).toBe(false)
    expect(hasPathConflict(items, '随笔/第一篇.md', '随笔/第一篇.md')).toBe(false)
    expect(hasPathConflict(items, '随手记.md', '归档/旧项目.md')).toBe(true)
  })
})

describe('resolveMoveDrop', () => {
  it('allows a folder to move into another folder', () => {
    expect(
      resolveMoveDrop('随笔', 'folder', { kind: 'folder', path: '归档' }),
    ).toEqual({ folder: '归档', allowed: true })
  })

  it('rejects moving a folder into itself or its descendant', () => {
    expect(
      resolveMoveDrop('随笔', 'folder', { kind: 'folder', path: '随笔' }).allowed,
    ).toBe(false)
    expect(
      resolveMoveDrop('随笔', 'folder', { kind: 'note', path: '随笔/第一篇.md' })
        .allowed,
    ).toBe(false)
  })
})

describe('withAncestorFolders', () => {
  it('adds missing ancestor folders', () => {
    expect(withAncestorFolders(['a/b/c', 'x'])).toEqual(['a', 'a/b', 'a/b/c', 'x'])
  })
})

describe('renameDraftFromPath', () => {
  it('hides markdown extensions but keeps other suffixes visible', () => {
    expect(renameDraftFromPath('a/note.md')).toBe('note')
    expect(renameDraftFromPath('a/note.markdown')).toBe('note')
    expect(renameDraftFromPath('a/plain.txt')).toBe('plain.txt')
    expect(renameDraftFromPath('a/archive.tar.gz')).toBe('archive.tar.gz')
    expect(renameDraftFromPath('a/资料.pdf')).toBe('资料.pdf')
  })
})
