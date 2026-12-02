import { describe, expect, it } from 'vitest'
import { sanitizeTitle, titleToFilename, uniqueFilename } from '../core/title'

describe('title -> filename', () => {
  it('把 Windows 非法字符换成全角', () => {
    expect(titleToFilename('第一章: 为什么是 Markdown?')).toBe(
      '第一章： 为什么是 Markdown？.md',
    )
    expect(titleToFilename('a/b\\c*d"e<f>g|h')).toBe('a／b＼c＊d＂e＜f＞g｜h.md')
  })

  it('去掉结尾的点和空格', () => {
    expect(titleToFilename('abc. ')).toBe('abc.md')
    expect(sanitizeTitle('abc...   ')).toBe('abc')
  })

  it('处理 Windows 保留名', () => {
    expect(titleToFilename('CON')).toBe('_CON.md')
    expect(titleToFilename('com1.txt')).toBe('_com1.txt.md')
  })

  it('空标题用默认名', () => {
    expect(titleToFilename('   ')).toBe('未命名.md')
  })

  it('超长标题截断并加 hash', () => {
    const title = '长'.repeat(200)
    const filename = titleToFilename(title)
    expect(filename.endsWith('.md')).toBe(true)
    expect(filename.length).toBeLessThan(140)
    expect(filename).toMatch(/~\w{8}\.md$/)
  })

  it('重名时追加序号', () => {
    const existing = new Set(['笔记.md', '笔记 (2).md'])
    expect(uniqueFilename('笔记.md', (name) => existing.has(name))).toBe('笔记 (3).md')
  })
})
