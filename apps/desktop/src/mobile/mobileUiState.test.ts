import { describe, expect, it } from 'vitest'
import {
  MOBILE_UI_STATE_PATH,
  emptyMobileUiState,
  normalizeMobileUiState,
} from './mobileUiState'

describe('移动端界面记忆', () => {
  it('和桌面端不是同一份文件', () => {
    expect(MOBILE_UI_STATE_PATH).toBe('.mdynote/local/ui-state-mobile.json')
  })

  it('空状态只带版本和空的大纲记录', () => {
    expect(emptyMobileUiState()).toEqual({ version: 1, outlineCollapsed: {} })
  })

  it('treeExpanded 缺省 = 默认全折叠（空）', () => {
    // 缺省时是 undefined：调用方按「全部折叠」处理
    expect(normalizeMobileUiState({}).treeExpanded).toBeUndefined()
    expect(normalizeMobileUiState({ treeExpanded: [] }).treeExpanded).toEqual([])
    expect(normalizeMobileUiState({ treeExpanded: ['论文'] }).treeExpanded).toEqual(['论文'])
  })

  it('折叠记录原样保留（不再区分版本）', () => {
    const state = normalizeMobileUiState({
      treeExpanded: ['论文'],
      outlineCollapsed: { 'a.md': ['h1-x'] },
      sortKey: 'name',
      activePath: 'a.md',
    })
    expect(state.treeExpanded).toEqual(['论文'])
    expect(state.outlineCollapsed).toEqual({ 'a.md': ['h1-x'] })
    expect(state.sortKey).toBe('name')
    expect(state.activePath).toBe('a.md')
  })

  it('字段类型不对时退回默认值，不抛错', () => {
    const state = normalizeMobileUiState({
      version: 1,
      treeExpanded: 'oops',
      outlineCollapsed: { 'a.md': ['h1-x', 3, null], '': ['ignored'] },
      sortKey: 'bad',
      sortOrder: 'up',
    })
    expect(state).toEqual({
      version: 1,
      outlineCollapsed: { 'a.md': ['h1-x'] },
    })
  })

  it('排序设置会被保留', () => {
    expect(normalizeMobileUiState({ sortKey: 'name', sortOrder: 'asc' })).toMatchObject({
      sortKey: 'name',
      sortOrder: 'asc',
    })
  })

  it('整份是垃圾数据也能得到可用状态', () => {
    expect(normalizeMobileUiState(null)).toEqual({ version: 1, outlineCollapsed: {} })
    expect(normalizeMobileUiState('{"treeExpanded":[]}')).toEqual({
      version: 1,
      outlineCollapsed: {},
    })
  })
})
