import { describe, expect, it } from 'vitest'
import { REMOTE_IDLE_ADOPT_MS, shouldAdoptRemote } from './remoteSync'

describe('远端修改是否直接采用', () => {
  it('有未保存改动时不采用', () => {
    const now = Date.now()
    expect(
      shouldAdoptRemote({ dirty: true, lastLocalEditAt: now - REMOTE_IDLE_ADOPT_MS * 2, now }),
    ).toBe(false)
  })

  it('最近 10 分钟编辑过不采用', () => {
    const now = Date.now()
    expect(
      shouldAdoptRemote({ dirty: false, lastLocalEditAt: now - 60_000, now }),
    ).toBe(false)
  })

  it('闲置超过 10 分钟可以采用', () => {
    const now = Date.now()
    expect(
      shouldAdoptRemote({
        dirty: false,
        lastLocalEditAt: now - REMOTE_IDLE_ADOPT_MS,
        now,
      }),
    ).toBe(true)
  })

  it('从未编辑过可以直接采用', () => {
    const now = Date.now()
    expect(shouldAdoptRemote({ dirty: false, lastLocalEditAt: 0, now })).toBe(true)
  })
})
