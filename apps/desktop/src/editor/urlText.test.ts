import { describe, expect, it } from 'vitest'
import { findUrlAt, findUrls, isHttpUrl, trimUrl } from './urlText'

describe('裸链接识别', () => {
  it('在中文括号处截断（《Eva》论文里的写法）', () => {
    const text = '做批量放置赛道。开了代码（https://github.com/uw-mad-dash/Eva）。行文风格比较AI。'
    const start = text.indexOf('https://')
    const urls = findUrls(text)

    expect(urls).toHaveLength(1)
    expect(urls[0].url).toBe('https://github.com/uw-mad-dash/Eva')
    expect(urls[0].start).toBe(start)
  })

  it('去掉句尾英文标点，但保留成对括号', () => {
    expect(trimUrl('https://example.com/a.')).toBe('https://example.com/a')
    expect(trimUrl('https://example.com/a,')).toBe('https://example.com/a')
    expect(trimUrl('https://en.wikipedia.org/wiki/Foo_(bar)')).toBe(
      'https://en.wikipedia.org/wiki/Foo_(bar)',
    )
    expect(trimUrl('https://example.com/a)')).toBe('https://example.com/a')
    expect(trimUrl('https://example.com/a）。')).toBe('https://example.com/a')
  })

  it('一行里能识别多个链接', () => {
    const text = '先看 https://a.example.com/x，再看 https://b.example.com/y'
    expect(findUrls(text).map((match) => match.url)).toEqual([
      'https://a.example.com/x',
      'https://b.example.com/y',
    ])
  })

  it('按点击位置找链接', () => {
    const text = '见（https://github.com/uw-mad-dash/Eva）。'
    const start = text.indexOf('https://')
    expect(findUrlAt(text, start + 5)).toBe('https://github.com/uw-mad-dash/Eva')
    expect(findUrlAt(text, start - 1)).toBeNull()
    expect(findUrlAt(text, text.length - 1)).toBeNull()
  })

  it('只接受合法的 http/https 地址', () => {
    expect(isHttpUrl('https://example.com')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:5173/')).toBe(true)
    expect(isHttpUrl('ftp://example.com')).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpUrl('https://')).toBe(false)
    expect(isHttpUrl('https://exa mple.com')).toBe(false)
  })
})
