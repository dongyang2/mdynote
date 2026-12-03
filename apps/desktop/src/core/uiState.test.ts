import { describe, expect, it } from 'vitest'
import { normalizeUiState } from './uiState'

describe('uiState', () => {
  it('normalizes session, tree and outline state', () => {
    expect(
      normalizeUiState({
        openPaths: ['a.md', 1, 'b.md'],
        activePath: 'b.md',
        cursor: { 'a.md': 12, 'b.md': 'bad' },
        treeExpanded: ['folder'],
        outlineCollapsed: { 'a.md': ['12'] },
      }),
    ).toEqual({
      version: 2,
      openPaths: ['a.md', 'b.md'],
      activePath: 'b.md',
      cursor: { 'a.md': 12 },
      treeExpanded: ['folder'],
      outlineCollapsed: { 'a.md': ['12'] },
    })
  })

  it('leaves treeExpanded undefined when the notebook has no saved state', () => {
    expect(normalizeUiState({}).treeExpanded).toBeUndefined()
  })
})

describe('uiState sort memory', () => {
  it('restores valid sort key/order and drops invalid values', () => {
    expect(
      normalizeUiState({ sortKey: 'name', sortOrder: 'asc' }),
    ).toMatchObject({ sortKey: 'name', sortOrder: 'asc' })
    expect(
      normalizeUiState({ sortKey: 'bad', sortOrder: 'up' }),
    ).not.toHaveProperty('sortKey')
  })
})
