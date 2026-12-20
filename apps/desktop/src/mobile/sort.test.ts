import { describe, expect, it } from 'vitest'
import { SORT_KEY_LABELS, SORT_ORDER_LABELS, sortEntries } from './sort'

const entries = [
  { title: '乙', created: 200, modified: 100 },
  { title: '甲', created: 100, modified: 300 },
  { title: '丙', created: 300, modified: 200 },
]

describe('文件目录排序', () => {
  it('名称按中文自然序，升降序各自正确', () => {
    expect(sortEntries(entries, { key: 'name', order: 'asc' }).map((e) => e.title)).toEqual([
      '丙',
      '甲',
      '乙',
    ])
    expect(sortEntries(entries, { key: 'name', order: 'desc' }).map((e) => e.title)).toEqual([
      '乙',
      '甲',
      '丙',
    ])
  })

  it('创建时间 / 修改时间按毫秒时间戳比较', () => {
    expect(sortEntries(entries, { key: 'created', order: 'asc' }).map((e) => e.title)).toEqual([
      '甲',
      '乙',
      '丙',
    ])
    expect(sortEntries(entries, { key: 'modified', order: 'desc' }).map((e) => e.title)).toEqual([
      '甲',
      '丙',
      '乙',
    ])
  })

  it('时间相同按名称兜底，顺序稳定', () => {
    const same = [
      { title: '乙', created: 1, modified: 1 },
      { title: '甲', created: 1, modified: 1 },
    ]
    expect(sortEntries(same, { key: 'created', order: 'desc' }).map((e) => e.title)).toEqual([
      '甲',
      '乙',
    ])
  })

  it('不改原数组', () => {
    const source = [...entries]
    sortEntries(source, { key: 'name', order: 'asc' })
    expect(source).toEqual(entries)
  })

  it('每个维度和方向都有中文标签', () => {
    expect(Object.values(SORT_KEY_LABELS)).toEqual(['创建时间', '修改时间', '名称'])
    expect(Object.values(SORT_ORDER_LABELS)).toEqual(['升序', '降序'])
  })
})
