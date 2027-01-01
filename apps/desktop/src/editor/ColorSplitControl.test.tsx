import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ColorSplitControl } from './ColorSplitControl'
import { DEFAULT_TEXT_PALETTE } from '../core/colors'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function render(node: React.ReactNode) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(node)
  })
}

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  root = null
  container = null
  document.body.innerHTML = ''
})

describe('ColorSplitControl', () => {
  it('点击色块直接应用当前默认色', async () => {
    const onApply = vi.fn()
    const onCommit = vi.fn()
    await render(
      <ColorSplitControl
        label="字色"
        value="#111111"
        palette={['#111111', '#ff0000']}
        onApply={onApply}
        onCommit={onCommit}
      />,
    )

    const swatch = container!.querySelector('.color-split-swatch') as HTMLButtonElement
    await act(async () => {
      swatch.click()
    })

    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('instant 模式没有确定/取消，点色块立即提交', async () => {
    const onApply = vi.fn()
    const onCommit = vi.fn()
    await render(
      <ColorSplitControl
        label="高亮"
        instant
        value="#fff3a3"
        palette={['#fff3a3', '#bde0fe']}
        onApply={onApply}
        onCommit={onCommit}
        defaultOpen
      />,
    )

    expect(document.body.textContent).not.toContain('确定')
    expect(document.body.textContent).not.toContain('取消')

    const chips = document.querySelectorAll<HTMLButtonElement>('.color-chip')
    expect(chips.length).toBe(2)
    await act(async () => {
      chips[1].click()
    })
    expect(onCommit).toHaveBeenCalledWith('#bde0fe')
  })

  it('自定义选色松手后保留预设面板和圆点，仍可继续拖动', async () => {
    const onCommit = vi.fn()
    await render(
      <ColorSplitControl
        label="字色"
        instant
        defaultOpen
        value="#ff0000"
        palette={DEFAULT_TEXT_PALETTE}
        onApply={vi.fn()}
        onCommit={onCommit}
      />,
    )
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.color-custom-trigger')!.click()
    })

    // jsdom 没有布局，给实际取色区域及圆点提供尺寸。
    const area = document.querySelector<HTMLElement>('.ant-color-picker-select')!
    const dot = area.querySelector<HTMLElement>('.ant-color-picker-handler')!.parentElement!
    area.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
    dot.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
    const mouse = (type: string, clientX: number, clientY: number) =>
      act(async () => {
        area.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }))
      })

    // 底边整行都是黑色，仅保存 HEX 会把圆点移回左端。
    await mouse('mousedown', 75, 100)
    await mouse('mouseup', 75, 100)
    expect(onCommit).toHaveBeenCalledWith('#000000')
    expect(document.querySelectorAll('.color-chip')).toHaveLength(12)
    expect(document.querySelector('.color-custom code')?.textContent).toBe('#000000')
    expect(dot.style.left).toBe('75%')
    expect(dot.style.top).toBe('100%')

    await mouse('mousedown', 75, 100)
    await mouse('mousemove', 50, 50)
    expect(onCommit).toHaveBeenCalledTimes(1)
    await mouse('mouseup', 50, 50)
    expect(onCommit).toHaveBeenCalledTimes(2)
    expect(dot.style.left).toBe('50%')
    expect(dot.style.top).toBe('50%')

    const arrow = container!.querySelector('.color-split-arrow')!
    expect(arrow.classList.contains('ant-popover-open')).toBe(true)
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(arrow.classList.contains('ant-popover-open')).toBe(false)
  })

  it('下拉里选色后点确定才提交，点取消不提交', async () => {
    const onApply = vi.fn()
    const onCommit = vi.fn()
    await render(
      <ColorSplitControl
        label="字色"
        value="#111111"
        palette={['#111111', '#ff0000']}
        onApply={onApply}
        onCommit={onCommit}
        defaultOpen
      />,
    )

    const chips = document.querySelectorAll('.color-chip')
    expect(chips.length).toBe(2)

    await act(async () => {
      ;(chips[1] as HTMLButtonElement).click()
    })

    const confirm = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.replace(/\s/g, '') === '确定',
    )
    expect(confirm).toBeTruthy()

    await act(async () => {
      confirm!.click()
    })

    expect(onCommit).toHaveBeenCalledWith('#ff0000')
  })
})
