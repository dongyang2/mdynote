import { describe, expect, it } from 'vitest'
import { joinFrontmatter, splitFrontmatter } from '../core/frontmatter'

describe('frontmatter', () => {
  it('解析 title 和未知字段', () => {
    const text = '---\ntitle: "第一章: 开头"\nid: 01J\ntags:\n  - a\n---\n\n# 正文\n'
    const parsed = splitFrontmatter(text)
    expect(parsed.hasFrontmatter).toBe(true)
    expect(parsed.data.title).toBe('第一章: 开头')
    expect(parsed.data.id).toBe('01J')
    expect(parsed.data.tags).toEqual(['a'])
    expect(parsed.body).toBe('# 正文\n')
  })

  it('没有 frontmatter 时原样返回', () => {
    const text = '# 标题\n\n正文\n'
    const parsed = splitFrontmatter(text)
    expect(parsed.hasFrontmatter).toBe(false)
    expect(parsed.data).toEqual({})
    expect(parsed.body).toBe(text)
  })

  it('写回后可以再次解析', () => {
    const data = { title: 'a: b', id: '01J', unknown: { nested: true } }
    const text = joinFrontmatter(data, '# body\n')
    const parsed = splitFrontmatter(text)
    expect(parsed.data).toEqual(data)
    expect(parsed.body).toBe('# body\n')
  })
})
