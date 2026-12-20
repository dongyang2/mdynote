import { describe, expect, it } from 'vitest'
import { clientDisplayName } from './clientName'

describe('客户端文件全名规则', () => {
  it('Markdown 优先用 frontmatter title，不显示 .md/.markdown 后缀', () => {
    expect(clientDisplayName('随笔/第一篇.md', '第一篇：颜色与字号')).toBe(
      '第一篇：颜色与字号',
    )
    expect(clientDisplayName('随笔/食物谱.md')).toBe('食物谱')
    expect(clientDisplayName('C:\\notes\\a.markdown')).toBe('a')
    expect(clientDisplayName('a.md', '标题.md')).toBe('标题')
  })

  it('没有 title 时去掉 Markdown 扩展名', () => {
    expect(clientDisplayName('长名字笔记.md')).toBe('长名字笔记')
    expect(clientDisplayName('dir/空名称.markdown')).toBe('空名称')
  })

  it('.txt 和其他文件保留完整文件名', () => {
    expect(clientDisplayName('笔记/说明.txt')).toBe('说明.txt')
    expect(clientDisplayName('资料/图片.png')).toBe('图片.png')
    expect(clientDisplayName('a.txt', '自定义标题')).toBe('a.txt')
  })
})
