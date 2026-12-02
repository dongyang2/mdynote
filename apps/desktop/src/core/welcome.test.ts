import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { createExtensions } from '../editor/extensions'
import {
  shouldShowBootSplash,
  WELCOME_BODY,
  WELCOME_PATH,
  WELCOME_TITLE,
} from './welcome'

const editors: Editor[] = []

function createEditor(content: string): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: createExtensions(),
    content,
    contentType: 'markdown',
  } as never)
  editors.push(editor)
  return editor
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy()
  }
  document.body.innerHTML = ''
})

describe('welcome page', () => {
  it('文件名与标题符合客户端首启页面', () => {
    expect(WELCOME_PATH).toBe('欢迎页面.md')
    expect(WELCOME_TITLE).toBe('欢迎页面')
  })

  it('正文能被 Markdown 解析器读入且往返不丢内容', () => {
    const markdown = createEditor(WELCOME_BODY).getMarkdown()

    expect(markdown).toContain('# 欢迎使用 mdynote')
    expect(markdown).toContain('笔记区')
  })

  it('保留欢迎页里的字色字号、高亮、表格与代码块', () => {
    const markdown = createEditor(WELCOME_BODY).getMarkdown()

    expect(markdown).toMatch(/color:\s*#d42613/i)
    expect(markdown).toMatch(/font-size:\s*19px/i)
    expect(markdown).toContain('hltr-yellow')
    expect(markdown).toMatch(/\|\s*---/)
    expect(markdown).toMatch(/```text/)
  })

  it('开头顶格引导先打开笔记区，并说明这里的内容不会保存', () => {
    const markdown = createEditor(WELCOME_BODY).getMarkdown()

    // 引导必须在「笔记区是什么」「东西都写进了 Markdown」之前出现。
    const guideIndex = markdown.indexOf('先打开笔记区')
    expect(guideIndex).toBeGreaterThan(-1)
    expect(guideIndex).toBeLessThan(markdown.indexOf('「笔记区」是什么'))
    expect(markdown.indexOf('不会保存')).toBeLessThan(
      markdown.indexOf('「笔记区」是什么'),
    )

    // 菜单路径要写清是左上角，避免用户去别处找。
    expect(markdown).toContain('左上角')
    expect(markdown).toContain('打开笔记区')
    expect(markdown).toContain('新建笔记区')
  })
})

describe('shouldShowBootSplash', () => {
  it('有上次笔记区时先显示启动页，避免欢迎页闪一下', () => {
    expect(
      shouldShowBootSplash({
        isTauri: true,
        forceWelcome: false,
        savedRoot: 'E:\\notes',
      }),
    ).toBe(true)
  })

  it('首次启动没有笔记区时直接显示欢迎页', () => {
    expect(
      shouldShowBootSplash({ isTauri: true, forceWelcome: false, savedRoot: '' }),
    ).toBe(false)
    expect(
      shouldShowBootSplash({ isTauri: true, forceWelcome: false, savedRoot: '   ' }),
    ).toBe(false)
  })

  it('强制预览欢迎页或纯 Web 环境下不显示启动页', () => {
    expect(
      shouldShowBootSplash({
        isTauri: true,
        forceWelcome: true,
        savedRoot: 'E:\\notes',
      }),
    ).toBe(false)
    expect(
      shouldShowBootSplash({
        isTauri: false,
        forceWelcome: false,
        savedRoot: 'E:\\notes',
      }),
    ).toBe(false)
  })
})
