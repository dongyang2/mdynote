import { describe, expect, it } from 'vitest'
import {
  buildMarkdownFile,
  externalTitleFor,
  isExternalMarkdownPath,
  loadExternalTabsSession,
  prepareMarkdownFile,
  resolveExternalImagePath,
  saveExternalTabsSession,
} from './externalFile'

describe('external Markdown file', () => {
  it('keeps frontmatter bytes and only replaces the body on save', () => {
    const raw = '---\ntitle: "第一章"\ntags:\n  - a\n---\n\n# 正文\n'
    const prepared = prepareMarkdownFile(raw)
    expect(prepared.prefix).toBe('---\ntitle: "第一章"\ntags:\n  - a\n---\n\n')
    expect(prepared.body).toBe('# 正文\n')
    expect(prepared.data.title).toBe('第一章')
    expect(buildMarkdownFile(prepared, '# 新正文\n')).toBe(
      '---\ntitle: "第一章"\ntags:\n  - a\n---\n\n# 新正文\n',
    )
  })

  it('does not invent frontmatter for a plain Markdown file', () => {
    const prepared = prepareMarkdownFile('# 标题\n\n正文\n')
    expect(prepared.prefix).toBe('')
    expect(prepared.body).toBe('# 标题\n\n正文\n')
    expect(buildMarkdownFile(prepared, '# 改过\n')).toBe('# 改过\n')
  })

  it('preserves BOM and CRLF line endings', () => {
    const raw = '\uFEFF---\r\ntitle: t\r\n---\r\n\r\n第一行\r\n第二行\r\n'
    const prepared = prepareMarkdownFile(raw)
    expect(prepared.bom).toBe('\uFEFF')
    expect(prepared.crlf).toBe(true)
    expect(prepared.data).toEqual({ title: 't' })
    expect(prepared.body).toBe('第一行\r\n第二行\r\n')
    expect(buildMarkdownFile(prepared, '第一行\n第二行\n')).toBe(
      '\uFEFF---\r\ntitle: t\r\n---\r\n\r\n第一行\r\n第二行\r\n',
    )
  })

  it('treats invalid frontmatter as normal body', () => {
    const raw = '---\nnot: [valid\n---\n\n正文\n'
    const prepared = prepareMarkdownFile(raw)
    expect(prepared.prefix).toBe('')
    expect(prepared.body).toBe(raw)
  })

  it('recognises only absolute Markdown paths as external files', () => {
    expect(isExternalMarkdownPath('E:\\notes\\a.md')).toBe(true)
    expect(isExternalMarkdownPath('/home/user/a.markdown')).toBe(true)
    expect(isExternalMarkdownPath('随笔/a.md')).toBe(false)
    expect(isExternalMarkdownPath('E:\\notes\\a.txt')).toBe(false)
  })

  it('uses frontmatter title or the file name for tab labels', () => {
    expect(externalTitleFor('E:\\notes\\a.md', { title: '第一章' })).toBe('第一章')
    expect(externalTitleFor('E:\\notes\\a.md', {})).toBe('a')
  })

  it('stores and restores only valid external Markdown tabs', () => {
    localStorage.clear()
    saveExternalTabsSession({
      paths: ['E:\\notes\\a.md', '随笔/b.md'],
      active: 'E:\\notes\\a.md',
    })
    expect(loadExternalTabsSession()).toEqual({
      paths: ['E:\\notes\\a.md'],
      active: 'E:\\notes\\a.md',
    })
    localStorage.clear()
  })

  it('resolves images relative to the opened file directory', () => {
    expect(
      resolveExternalImagePath('E:\\notes\\a.md', 'img/x.png'),
    ).toBe('E:/notes/img/x.png')
    expect(
      resolveExternalImagePath('E:/notes/sub/a.md', '../.img/x.png'),
    ).toBe('E:/notes/.img/x.png')
    expect(
      resolveExternalImagePath('/home/user/notes/a.md', 'img/x.png'),
    ).toBe('/home/user/notes/img/x.png')
  })

  it('keeps absolute image paths and ignores remote URLs', () => {
    expect(resolveExternalImagePath('E:/notes/a.md', 'D:\\img\\x.png')).toBe(
      'D:/img/x.png',
    )
    expect(resolveExternalImagePath('/home/user/a.md', '/tmp/x.png')).toBe(
      '/tmp/x.png',
    )
    expect(
      resolveExternalImagePath('E:/notes/a.md', 'https://example.com/x.png'),
    ).toBeNull()
    expect(
      resolveExternalImagePath('E:/notes/a.md', 'data:image/png;base64,xxx'),
    ).toBeNull()
  })
})
