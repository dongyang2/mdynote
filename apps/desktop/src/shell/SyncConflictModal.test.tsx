import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { compareSyncText, SyncConflictModal } from './SyncConflictModal'

describe('同步冲突对比', () => {
  it('中间插入和尾部删除分别导航，不截断长文本', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `记录-${i}`)
    const { blocks, count } = compareSyncText(lines.join('\n'), ['新增', ...lines.slice(0, -1)].join('\n'))
    expect(count).toBe(2)
    expect(blocks[0]).toMatchObject({ left: '', change: 1 })
    expect(blocks.at(-1)).toMatchObject({ right: '', change: 2 })
    expect(blocks.at(-1)?.left).toContain('记录-1999')
    expect(blocks.map((b) => b.right).join('\n')).toContain('记录-1000')
  })

  it('保留两端完整内容，可跳转、选择版本和稍后处理，执行中禁止重复提交', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const snapshot = {
      original: '日记.md', copy: '日记.sync-conflict-20261222-190102-ABCDEFG.md',
      originalText: '原文\n共同\n末尾', copyText: '新文\n共同\n结尾',
      originalTime: 1000, copyTime: 2000,
    }
    const onLater = vi.fn()
    const onChoose = vi.fn()
    const render = (busy: boolean) => act(async () => {
      root.render(<SyncConflictModal {...{ snapshot, busy, onLater, onChoose }} />)
    })
    const button = (text: string) => Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.includes(text),
    )!
    try {
      await render(false)
      for (const text of ['原文', '新文', '共同', '末尾', '结尾', '系统回收站']) {
        expect(document.body.textContent).toContain(text)
      }
      await act(async () => button('下一处').click())
      expect(document.body.textContent).toContain('第 2 / 2 处差异')
      await act(async () => button('上一处').click())
      expect(document.body.textContent).toContain('第 1 / 2 处差异')
      await act(async () => button('保留原文件').click())
      await act(async () => button('保留冲突副本').click())
      await act(async () => button('稍后处理').click())
      expect(onChoose.mock.calls).toEqual([['original'], ['copy']])
      expect(onLater).toHaveBeenCalledOnce()
      await render(true)
      expect(button('保留冲突副本').disabled).toBe(true)
      expect(button('保留原文件').disabled).toBe(true)
      expect(button('稍后处理').disabled).toBe(true)
    } finally {
      await act(async () => root.unmount())
      host.remove()
    }
  })
})
