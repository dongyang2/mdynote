import { describe, expect, it } from 'vitest'
import {
  imageExtensionForFile,
  imageNameFromSrc,
  imageTimestamp,
  isImageFile,
  notebookImagePath,
  replaceImageLinkInMarkdown,
  resolveNotebookImage,
} from './images'

function imageFile(name: string, type: string): File {
  return new File(['x'], name, { type })
}

describe('图片路径与格式', () => {
  it('嵌套笔记用 ../../ 指到笔记区 .img', () => {
    expect(
      notebookImagePath(
        'E:\\notes',
        'a/b/note.md',
        '../../.img/2026/20261129101421.png',
      ),
    ).toBe('E:/notes/.img/2026/20261129101421.png')
  })

  it('根目录笔记用 .img 开头', () => {
    expect(notebookImagePath('/notes', 'note.md', '.img/2026/20261129101421.png')).toBe(
      '/notes/.img/2026/20261129101421.png',
    )
  })

  it('保留绝对路径，跳过远程和 data URL', () => {
    expect(notebookImagePath('/notes', 'a/note.md', 'C:\\pics\\a.png')).toBe(
      'C:/pics/a.png',
    )
    expect(notebookImagePath('/notes', 'a/note.md', 'https://x/a.png')).toBeNull()
    expect(notebookImagePath('/notes', 'a/note.md', 'data:image/png;base64,xx')).toBeNull()
  })

  it('拒绝跳出笔记区的相对路径', () => {
    expect(notebookImagePath('/notes', 'note.md', '../../a.png')).toBeNull()
  })

  it('解码路径里的空格和中文', () => {
    expect(notebookImagePath('/notes', 'a/note.md', '../.img/a%20b.png')).toBe(
      '/notes/.img/a b.png',
    )
    expect(notebookImagePath('/notes', 'note.md', '.img/2026/封面.png')).toBe(
      '/notes/.img/2026/封面.png',
    )
    expect(notebookImagePath('/notes', 'note.md', '.img/2026/a%23b.png')).toBe(
      '/notes/.img/2026/a#b.png',
    )
  })

  it('浏览器环境不改写原始 src', () => {
    expect(resolveNotebookImage('../../.img/a.png', '/notes', 'a/note.md')).toBe(
      '../../.img/a.png',
    )
  })

  it('生成精确到秒的本地时间戳', () => {
    expect(imageTimestamp(new Date(2026, 10, 29, 10, 14, 21))).toBe('20261129101421')
  })

  it('从图片 src 取文件名和扩展名', () => {
    expect(imageNameFromSrc('../../.img/2026/20261129101421.png')).toEqual({
      name: '20261129101421',
      ext: 'png',
    })
    expect(imageNameFromSrc('../../.img/2026/%E5%B0%81%E9%9D%A2%20A.png')).toEqual({
      name: '封面 A',
      ext: 'png',
    })
  })

  it('重命名时只替换对应图片链接，保留其他内容', () => {
    const text = '# 标题\n\n![x](../../.img/2026/Chimera表1.png)\n\n正文\n'
    expect(
      replaceImageLinkInMarkdown(
        text,
        '../../.img/2026/Chimera表1.png',
        '../../.img/2026/图1.png',
      ),
    ).toBe('# 标题\n\n![x](../../.img/2026/图1.png)\n\n正文\n')
  })

  it('重命名替换兼容空格/括号编码差异', () => {
    const text = '![](../../.img/2026/a%20b.png)'
    expect(
      replaceImageLinkInMarkdown(
        text,
        '../../.img/2026/a%20b.png',
        '../../.img/2026/c%20d.png',
      ),
    ).toBe('![](../../.img/2026/c%20d.png)')
    expect(
      replaceImageLinkInMarkdown(
        '![](../../.img/2026/a b.png)',
        '../../.img/2026/a%20b.png',
        '../../.img/2026/c%20d.png',
      ),
    ).toBe('![](../../.img/2026/c d.png)')
  })

  it('按 MIME / 后缀决定扩展名', () => {
    expect(imageExtensionForFile(imageFile('x.png', 'image/png'))).toBe('png')
    expect(imageExtensionForFile(imageFile('x.jpeg', 'image/jpeg'))).toBe('jpg')
    expect(imageExtensionForFile(imageFile('x.weird', 'image/webp'))).toBe('webp')
    expect(imageExtensionForFile(imageFile('x.bmp', ''))).toBe('bmp')
    expect(isImageFile(imageFile('x.png', ''))).toBe(true)
    expect(isImageFile(imageFile('x.txt', 'text/plain'))).toBe(false)
  })
})
