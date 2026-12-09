import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { TemplatePicker } from './TemplatePicker'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mount(props: Parameters<typeof TemplatePicker>[0]) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<TemplatePicker {...props} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

const templates = [{ name: '会议记录.md', path: '.mdynote/mold/会议记录.md' }]

describe('模板选择窗口', () => {
  it('点模板条目会回调 onPick', async () => {
    const onPick = vi.fn()
    await mount({
      open: true,
      mode: 'insert',
      templates,
      currentBody: '当前正文',
      onPick,
      onSaveAsTemplate: vi.fn(),
      onDeleteTemplate: vi.fn(),
      onClose: vi.fn(),
    })
    const item = document.querySelector<HTMLButtonElement>('.template-open')
    expect(item).not.toBeNull()
    await act(async () => {
      item!.click()
    })
    expect(onPick).toHaveBeenCalledWith(templates[0])
  })

  it('用当前正文保存模板', async () => {
    const onSaveAsTemplate = vi.fn()
    await mount({
      open: true,
      mode: 'new',
      templates,
      currentBody: '当前正文',
      onPick: vi.fn(),
      onSaveAsTemplate,
      onDeleteTemplate: vi.fn(),
      onClose: vi.fn(),
    })
    const input = document.querySelector<HTMLInputElement>('.template-save input')!
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )!.set!
    await act(async () => {
      setter.call(input, '周报')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const save = Array.from(document.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('保存为模板'),
    )
    expect(save).toBeDefined()
    await act(async () => {
      save!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onSaveAsTemplate).toHaveBeenCalledWith('周报', '当前正文')
  })

  it('没有打开的笔记时不能保存模板', async () => {
    await mount({
      open: true,
      mode: 'new',
      templates,
      currentBody: null,
      onPick: vi.fn(),
      onSaveAsTemplate: vi.fn(),
      onDeleteTemplate: vi.fn(),
      onClose: vi.fn(),
    })
    const save = Array.from(document.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('保存为模板'),
    )
    expect(save!.disabled).toBe(true)
  })
})
