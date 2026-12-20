import { describe, expect, it } from 'vitest'
import {
  isExternalPlainTextPath,
  isExternalTextPath,
  isMarkdownPath,
  isPlainTextFile,
  isSupportedTextFile,
  PLAIN_TEXT_EXTENSIONS,
} from './externalFile'

describe('文本文件判定', () => {
  it('Markdown 与 txt 都算支持', () => {
    expect(isSupportedTextFile('a.md')).toBe(true)
    expect(isSupportedTextFile('a.markdown')).toBe(true)
    expect(isSupportedTextFile('a.txt')).toBe(true)
  })

  it('常见纯文本按纯文本处理', () => {
    for (const extension of ['json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'csv', 'py', 'ts']) {
      expect(`${extension} 支持`).toBe(`${extension} 支持`)
      expect(isPlainTextFile(`note.${extension}`)).toBe(true)
    }
    expect(PLAIN_TEXT_EXTENSIONS.has('json')).toBe(true)
    expect(isMarkdownPath('note.md')).toBe(true)
    expect(isPlainTextFile('note.md')).toBe(false)
  })

  it('按扩展名大小写无关', () => {
    expect(isPlainTextFile('A.JSON')).toBe(true)
    expect(isPlainTextFile('A.TXT')).toBe(true)
  })

  it('无扩展名白名单（Dockerfile / .gitignore 等）', () => {
    expect(isPlainTextFile('Dockerfile')).toBe(true)
    expect(isPlainTextFile('.gitignore')).toBe(true)
  })

  it('二进制/未知格式不算', () => {
    expect(isSupportedTextFile('a.png')).toBe(false)
    expect(isSupportedTextFile('a.exe')).toBe(false)
    expect(isSupportedTextFile('a')).toBe(false)
  })

  it('绝对路径才当作独立文件', () => {
    expect(isExternalTextPath('E:\\notes\\a.json')).toBe(true)
    expect(isExternalPlainTextPath('E:\\notes\\a.json')).toBe(true)
    expect(isExternalPlainTextPath('E:\\notes\\a.md')).toBe(false)
    expect(isExternalTextPath('随笔/a.json')).toBe(false)
  })
})
