import { describe, expect, it } from 'vitest'
import {
  buildOutlineTree,
  collectOutlineIds,
  flattenVisibleOutline,
  isLegacyPositionKeys,
  outlineBaseLevel,
  pruneCollapsedKeys,
} from './outlineTree'
import type { HeadingInfo } from '../editor/editorState'

const headings: HeadingInfo[] = [
  { level: 1, text: '总览', pos: 0 },
  { level: 2, text: '细节', pos: 20 },
  { level: 2, text: '细节', pos: 40 },
  { level: 3, text: '更深', pos: 60 },
  { level: 1, text: '结尾', pos: 80 },
]

describe('buildOutlineTree', () => {
  it('按层级还原父子关系', () => {
    const tree = buildOutlineTree(headings)
    expect(tree.map((node) => node.text)).toEqual(['总览', '结尾'])
    expect(tree[0].children.map((node) => node.text)).toEqual(['细节', '细节'])
    // H3 挂在最近的那个同名 H2（第二个）下面
    expect(tree[0].children[0].children).toEqual([])
    expect(tree[0].children[1].children.map((node) => node.text)).toEqual(['更深'])
  })

  it('层级跳跃时挂到最近的上级，不会丢节点', () => {
    const tree = buildOutlineTree([
      { level: 1, text: 'A', pos: 0 },
      { level: 3, text: 'C', pos: 10 },
    ])
    expect(tree).toHaveLength(1)
    expect(tree[0].children[0].text).toBe('C')
  })

  it('同名同级的标题拿到不同 id，且 id 不随 pos 变化', () => {
    const tree = buildOutlineTree(headings)
    const ids = collectOutlineIds(tree).ids
    expect(ids).toEqual([
      'h1-总览',
      'h2-细节',
      'h2-细节~1',
      'h3-更深',
      'h1-结尾',
    ])
    // 所有标题上移 10 个位置后 id 依旧不变
    const shifted = headings.map((heading) => ({ ...heading, pos: heading.pos + 10 }))
    expect(collectOutlineIds(buildOutlineTree(shifted)).ids).toEqual(ids)
  })
})

describe('outlineBaseLevel', () => {
  it('取实际出现的最高级标题作为缩进基准', () => {
    expect(outlineBaseLevel(headings)).toBe(1)
    expect(outlineBaseLevel([{ level: 4, text: 'x', pos: 0 }, { level: 5, text: 'y', pos: 9 }])).toBe(4)
    expect(outlineBaseLevel([])).toBe(1)
  })
})

describe('flattenVisibleOutline', () => {
  it('折叠某个节点后隐藏其所有后代', () => {
    const tree = buildOutlineTree(headings)
    const collapsed = new Set(['h2-细节'])
    expect(flattenVisibleOutline(tree, collapsed).map((node) => node.id)).toEqual([
      'h1-总览',
      'h2-细节',
      'h2-细节~1',
      'h3-更深',
      'h1-结尾',
    ])
    // 折叠「总览」后只剩它自己和「结尾」
    expect(
      flattenVisibleOutline(tree, new Set(['h1-总览'])).map((node) => node.text),
    ).toEqual(['总览', '结尾'])
  })
})

describe('isLegacyPositionKeys / pruneCollapsedKeys', () => {
  it('纯数字 key 判定为旧版 pos 记录', () => {
    expect(isLegacyPositionKeys(['12', '40'])).toBe(true)
    expect(isLegacyPositionKeys(['h1-总览'])).toBe(false)
    expect(isLegacyPositionKeys([])).toBe(false)
    expect(isLegacyPositionKeys(undefined)).toBe(false)
  })

  it('丢掉已经不存在的标题 id', () => {
    const tree = buildOutlineTree(headings)
    expect(pruneCollapsedKeys(['h1-总览', 'h9-删掉了'], tree)).toEqual(['h1-总览'])
    expect(pruneCollapsedKeys(undefined, tree)).toEqual([])
  })
})
