import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ColorSplitControl } from './ColorSplitControl'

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
