import { describe, expect, it } from 'vitest'
import { buildTree, MOCK_ITEMS, type WorkspaceItem } from './mockWorkspace'

const titles = (nodes: ReturnType<typeof buildTree>) => nodes.map((node) => node.title)

describe('mixed tree sorting', () => {
  it('创建日期倒序：笔记可以排在文件夹上方', () => {
    expect(titles(buildTree(MOCK_ITEMS, 'created', 'desc'))).toEqual([
      '随手记',
      '随笔',
      '归档',
    ])
  })

  it('修改日期倒序：文件夹可以排在笔记上方', () => {
    expect(titles(buildTree(MOCK_ITEMS, 'modified', 'desc'))).toEqual([
      '随笔',
      '随手记',
      '归档',
    ])
  })

  it('修改日期倒序会改变同一文件夹内的顺序', () => {
    const tree = buildTree(MOCK_ITEMS, 'modified', 'desc')
    const folder = tree.find((node) => node.title === '随笔')
    expect(folder?.children?.map((node) => node.title)).toEqual([
      '第一篇：颜色与字号',
      '第二篇',
    ])
  })

  it('按名称升序/降序', () => {
    const items: WorkspaceItem[] = [
      { path: 'b.md', kind: 'note', title: 'b', created: '2020-01-01', modified: '2020-01-01' },
      { path: 'a.md', kind: 'note', title: 'a', created: '2020-01-02', modified: '2020-01-02' },
    ]
    expect(titles(buildTree(items, 'name', 'asc'))).toEqual(['a', 'b'])
    expect(titles(buildTree(items, 'name', 'desc'))).toEqual(['b', 'a'])
  })
})
