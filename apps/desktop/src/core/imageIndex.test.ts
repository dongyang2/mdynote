import { describe, expect, it } from 'vitest'
import {
  imageRelativePath,
  normalizeImageIndex,
  workspaceImagePath,
} from './imageIndex'

describe('图片索引路径换算', () => {
  it('Markdown 链接 → 笔记区路径（含 .. 和 URL 编码）', () => {
    expect(workspaceImagePath('论文/a.md', '../.img/2026/x.png')).toBe('.img/2026/x.png')
    expect(workspaceImagePath('a/b/c.md', '../../.img/x.png')).toBe('.img/x.png')
    expect(workspaceImagePath('a.md', '.img/Chimera%E8%A1%A81.png')).toBe('.img/Chimera表1.png')
    expect(workspaceImagePath('a.md', '../../.img/x.png')).toBeNull()
    expect(workspaceImagePath('a.md', 'https://example.com/x.png')).toBeNull()
    expect(workspaceImagePath('a.md', 'data:image/png;base64,xx')).toBeNull()
  })

  it('笔记区路径 → Markdown 链接（文件名做 URL 编码）', () => {
    expect(imageRelativePath('论文/a.md', '.img/2026/x.png')).toBe('../.img/2026/x.png')
    expect(imageRelativePath('a/b/c.md', '.img/x.png')).toBe('../../.img/x.png')
    expect(imageRelativePath('a.md', '.img/Chimera表1.png')).toBe('.img/Chimera表1.png')
  })

  it('容错：坏数据 / 缺字段不抛错', () => {
    expect(normalizeImageIndex(null)).toEqual({ version: 1, images: [] })
    const index = normalizeImageIndex({
      version: 0,
      images: [
        { id: 'x', filename: 'a.png', path: '.img/a.png', references: [{ note: 'n.md', link: 'l' }, { note: 3 }] },
        'oops',
        { path: '' },
      ],
    })
    expect(index.version).toBe(1)
    expect(index.images).toHaveLength(1)
    expect(index.images[0].references).toEqual([{ note: 'n.md', link: 'l' }])
  })
})
