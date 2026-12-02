import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useResizableWidth } from './useResizableWidth'

function Harness() {
  const { width, onPointerDown } = useResizableWidth({
    storageKey: 'test.sidebarWidth',
    initial: 250,
    min: 180,
    max: 420,
    direction: 'right',
  })
  return (
    <div>
      <span data-width>{width}</span>
      <div data-handle onPointerDown={onPointerDown} />
    </div>
  )
}

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  localStorage.clear()
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  root = null
  container = null
  document.body.innerHTML = ''
})

describe('useResizableWidth', () => {
  it('拖动右侧分割条会改宽度并持久化', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root!.render(<Harness />)
    })

    const handle = container.querySelector('[data-handle]') as HTMLElement
    await act(async () => {
      handle.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, clientX: 100 }),
      )
    })
    await act(async () => {
      handle.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 160 }))
    })
    await act(async () => {
      handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    })

    expect(container.querySelector('[data-width]')!.textContent).toBe('310')
    expect(localStorage.getItem('test.sidebarWidth')).toBe('310')
  })
})
