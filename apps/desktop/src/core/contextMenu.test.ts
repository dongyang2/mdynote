import { describe, expect, it } from 'vitest'
import { placeContextMenu } from './contextMenu'

const base = {
  width: 160,
  height: 120,
  viewportWidth: 1000,
  viewportHeight: 800,
}

describe('placeContextMenu', () => {
  it('keeps the menu below the cursor when it fits', () => {
    expect(placeContextMenu({ ...base, x: 80, y: 100 })).toEqual({
      left: 80,
      top: 100,
      flipped: false,
    })
  })

  it('flips above the cursor when the menu bottom reaches the boundary', () => {
    expect(placeContextMenu({ ...base, x: 80, y: 680 })).toEqual({
      left: 80,
      top: 560,
      flipped: true,
    })
  })

  it('flips when the menu would overflow the bottom', () => {
    expect(placeContextMenu({ ...base, x: 80, y: 760 })).toEqual({
      left: 80,
      top: 640,
      flipped: true,
    })
  })

  it('clamps horizontal and vertical positions inside the viewport', () => {
    expect(placeContextMenu({ ...base, x: 980, y: 20 })).toMatchObject({
      left: 832,
      top: 20,
      flipped: false,
    })
    expect(
      placeContextMenu({ ...base, height: 900, x: 0, y: 795 }),
    ).toMatchObject({
      left: 8,
      top: 8,
      flipped: true,
    })
  })
})
