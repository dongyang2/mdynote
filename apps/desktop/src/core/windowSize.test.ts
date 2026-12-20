import { beforeEach, describe, expect, it } from 'vitest'
import {
  loadWindowSize,
  normalizeWindowSize,
  saveWindowSize,
  WINDOW_SIZE_KEY,
} from './windowSize'

beforeEach(() => {
  localStorage.clear()
})

describe('窗口尺寸记忆', () => {
  it('小于最小尺寸的值会被抬到最小值，非法值返回 null', () => {
    expect(normalizeWindowSize(1200, 800)).toEqual({ width: 1200, height: 800 })
    expect(normalizeWindowSize(640, 480)).toEqual({ width: 900, height: 600 })
    expect(normalizeWindowSize(Number.NaN, 800)).toBeNull()
    expect(normalizeWindowSize(1200, Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('超过屏幕的尺寸会收缩到屏幕工作区', () => {
    expect(normalizeWindowSize(3000, 2000, 1920, 1080)).toEqual({
      width: 1920,
      height: 1080,
    })
  })

  it('保存和读取能往返，损坏的数据不会让启动失败', () => {
    expect(loadWindowSize()).toBeNull()
    saveWindowSize({ width: 1200, height: 800 })
    expect(JSON.parse(localStorage.getItem(WINDOW_SIZE_KEY)!)).toEqual({
      width: 1200,
      height: 800,
    })
    expect(loadWindowSize()).toEqual({ width: 1200, height: 800 })

    localStorage.setItem(WINDOW_SIZE_KEY, '{broken')
    expect(loadWindowSize()).toBeNull()
  })

  it('记住窗口位置；旧数据没有位置时仍能恢复尺寸', () => {
    saveWindowSize({ width: 1200, height: 800, x: -320, y: 140 })
    expect(loadWindowSize()).toEqual({
      width: 1200,
      height: 800,
      x: -320,
      y: 140,
    })

    localStorage.setItem(WINDOW_SIZE_KEY, JSON.stringify({ width: 1000, height: 700 }))
    expect(loadWindowSize()).toEqual({ width: 1000, height: 700 })

    localStorage.setItem(
      WINDOW_SIZE_KEY,
      JSON.stringify({ width: 1000, height: 700, x: 'bad', y: 12 }),
    )
    expect(loadWindowSize()).toEqual({ width: 1000, height: 700 })
  })
})
