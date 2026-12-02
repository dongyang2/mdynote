import { describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

describe('App smoke', () => {
  it('mounts editor, tree, toolbar and outline', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true

    const root = createRoot(container)
    await act(async () => {
      root.render(<App />)
    })

    expect(container.textContent).toContain('mdynote')
    expect(container.textContent).toContain('高亮')
    expect(container.querySelector('[title="查看 Markdown 输出"]')).not.toBeNull()
    expect(container.textContent).toContain('大纲')
    expect(container.textContent).toContain('第一篇：颜色与字号')
    expect(container.querySelector('.mdynote-prosemirror')).not.toBeNull()

    const tabs = container.querySelector<HTMLElement>('.tabs')
    expect(tabs?.style.getPropertyValue('--tab-max-chars')).toBe('9')

    const brand = container.querySelector<HTMLButtonElement>('.brand')
    expect(brand).not.toBeNull()
    await act(async () => {
      brand!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.body.textContent).toContain('新建笔记区')
    expect(document.body.textContent).toContain('打开笔记区')
    expect(document.body.textContent).toContain('打开 Markdown 文件')
    expect(document.body.textContent).toContain('关闭')

    await act(async () => {
      root.unmount()
    })
    document.body.innerHTML = ''
  })
})
