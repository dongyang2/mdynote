import { describe, expect, it } from 'vitest'
import { joinFrontmatter, splitFrontmatter, withFrontmatterId } from '../core/frontmatter'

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

describe('withFrontmatterId', () => {
  it('adds id without dropping existing fields', () => {
    const next = withFrontmatterId('---\ntitle: demo\ntags:\n  - a\n---\n\n正文\n', 'id-1')
    const parsed = splitFrontmatter(next)
    expect(parsed.data.title).toBe('demo')
    expect(parsed.data.tags).toEqual(['a'])
    expect(parsed.data.id).toBe('id-1')
    expect(parsed.body).toBe('正文\n')
  })

  it('creates frontmatter when the file has none', () => {
    const next = withFrontmatterId('# 标题\n', 'id-2')
    expect(next).toBe('---\nid: id-2\n---\n\n# 标题\n')
  })

  it('does not overwrite an existing id', () => {
    const text = '---\nid: old\n---\n\n正文\n'
    expect(withFrontmatterId(text, 'new')).toBe(text)
  })
})
