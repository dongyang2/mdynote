import { describe, expect, it } from 'vitest'
import { APP_VERSION, FRAMEWORK_VERSIONS, webviewVersion } from './appInfo'

describe('关于信息', () => {
  it('应用版本和框架版本都是可选的具体版本号', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(FRAMEWORK_VERSIONS.length).toBeGreaterThan(0)
    const names = new Set<string>()
    for (const item of FRAMEWORK_VERSIONS) {
      expect(item.name.trim()).not.toBe('')
      expect(item.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(names.has(item.name)).toBe(false)
      names.add(item.name)
    }
  })

  it('从 WebView2 的 UA 里解析运行时版本', () => {
    expect(
      webviewVersion(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.4370.45',
      ),
    ).toBe('158.0.4370.45')
    expect(
      webviewVersion(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
      ),
    ).toBeNull()
  })
})
