import { describe, expect, it } from 'vitest'
import { REMOTE_IDLE_ADOPT_MS, shouldAdoptRemote } from './remoteSync'

const now = 1_000_000_000_000

describe('远端更新是否直接采用', () => {
  it('有未保存改动时不采用', () => {
    expect(
      shouldAdoptRemote({ dirty: true, lastLocalEditAt: now - REMOTE_IDLE_ADOPT_MS * 2, now }),
    ).toBe(false)
  })

  it('最近刚编辑过（未满 10 分钟）不采用', () => {
    expect(
      shouldAdoptRemote({ dirty: false, lastLocalEditAt: now - 60_000, now }),
    ).toBe(false)
  })

  it('闲置超过 10 分钟就采用', () => {
    expect(
      shouldAdoptRemote({
        dirty: false,
        lastLocalEditAt: now - REMOTE_IDLE_ADOPT_MS - 1,
        now,
      }),
    ).toBe(true)
  })

  it('从没编辑过也采用', () => {
    expect(shouldAdoptRemote({ dirty: false, lastLocalEditAt: 0, now })).toBe(true)
  })
})
