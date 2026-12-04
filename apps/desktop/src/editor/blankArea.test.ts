import { describe, expect, it } from 'vitest'
import { blankAreaPosition, type BlankAreaView } from './blankArea'

function makeView(overrides: Partial<BlankAreaView> = {}): {
  view: BlankAreaView
  asked: Array<{ left: number; top: number }>
} {
  const asked: Array<{ left: number; top: number }> = []
  const dom = {
    getBoundingClientRect: () => ({ left: 100, right: 500, top: 0, bottom: 800, width: 400, height: 800 }),
  } as unknown as HTMLElement
  const view: BlankAreaView = {
    dom,
    state: { doc: { content: { size: 1000 } } },
    posAtCoords: (coords) => {
      asked.push(coords)
      return { pos: 42 }
    },
    ...overrides,
  }
  return { view, asked }
}

describe('空白处点击定位', () => {
  it('点右侧空白时把横坐标夹到内容宽度内', () => {
    const { view, asked } = makeView()
    expect(blankAreaPosition(view, { x: 900, y: 300 })).toBe(42)
    expect(asked[0].left).toBe(498)
    expect(asked[0].top).toBe(300)
  })

  it('点左侧空白时夹到内容左边', () => {
    const { view, asked } = makeView()
    blankAreaPosition(view, { x: 10, y: 300 })
    expect(asked[0].left).toBe(102)
  })

  it('点正文内部时横坐标不变', () => {
    const { view, asked } = makeView()
    blankAreaPosition(view, { x: 250, y: 300 })
    expect(asked[0].left).toBe(250)
  })

  it('找不到位置时落到文末', () => {
    const { view } = makeView({ posAtCoords: () => null })
    expect(blankAreaPosition(view, { x: 900, y: 3000 })).toBe(1000)
  })
})
