import { describe, expect, it } from 'vitest'
import { isWelcomePath, WELCOME_MOBILE_PATH, WELCOME_MOBILE_TITLE } from './welcomeMobile'

// 欢迎页正文（fixtures/welcome-mobile.md）归用户维护：
// 之前有两条按文案内容断言的测试（第一小节必须有引导、必须出现手机操作词），
// 用户改写文案后就红了——文案是用户的东西，测试不再校验正文，只校验虚拟路径 / 标题。
describe('安卓欢迎页', () => {
  it('虚拟路径不会和真实笔记路径冲突', () => {
    expect(WELCOME_MOBILE_PATH).toBe('mdynote:welcome')
    expect(isWelcomePath(WELCOME_MOBILE_PATH)).toBe(true)
    expect(isWelcomePath('mdynote:welcome.md')).toBe(false)
    expect(isWelcomePath('日记/今天.md')).toBe(false)
    expect(isWelcomePath(null)).toBe(false)
    expect(WELCOME_MOBILE_TITLE).toBe('欢迎使用 mdynote')
  })
})
