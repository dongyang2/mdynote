import { describe, expect, it } from 'vitest'
import { shouldShowBootSplash, WELCOME_PATH, WELCOME_TITLE } from './welcome'

// 欢迎页正文（fixtures/welcome.md）归用户维护：之前有三条按正文内容断言的测试
// （Markdown 往返、字色/字号/高亮/表格/代码块、引导顺序），改文案就会红。
// 文案是用户的东西，测试不再校验正文，只校验文件名/标题和启动页逻辑。
describe('welcome page', () => {
  it('文件名与标题符合客户端首启页面', () => {
    expect(WELCOME_PATH).toBe('欢迎页面.md')
    expect(WELCOME_TITLE).toBe('欢迎页面')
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
