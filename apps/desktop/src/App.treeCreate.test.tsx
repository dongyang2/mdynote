import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mountApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  root = createRoot(container)
  await act(async () => {
    root!.render(<App />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function waitFor<T>(check: () => T | null | false, timeout = 2000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() - start > timeout) throw new Error('waitFor timeout')
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }
}

async function chooseFolderMenu(label: string) {
  const title = container!.querySelector<HTMLElement>(
    '.sidebar .tree-title[data-tree-path="随笔"]',
  )!
  await act(async () => {
    title.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 120 }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const item = [...document.querySelectorAll<HTMLElement>('.ant-dropdown-menu-item')].find(
    (element) => element.textContent?.includes(label),
  )
  expect(item).toBeDefined()
  await act(async () => {
    item!.click()
    await new Promise((resolve) => setTimeout(resolve, 160))
  })
}

beforeEach(() => localStorage.clear())

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('新建文件/文件夹', () => {
  it('新建文件夹后直接在文件树内联重命名，不弹标题窗口', async () => {
    await mountApp()
    await chooseFolderMenu('新建文件夹')

    const input = await waitFor(() =>
      document.querySelector<HTMLInputElement>('.tree-rename-input'),
    )
    expect(input.value).toBe('新建文件夹')
    // 聚焦发生在渲染后的 effect 里，并行跑测试时可能晚一拍，这里等一会儿
    await waitFor(() => (document.activeElement === input ? input : null))
    expect(document.body.textContent).not.toContain('修改标题')
  })

  it('新建文件后直接在文件树内联重命名，不弹标题窗口', async () => {
    await mountApp()
    await chooseFolderMenu('新建文件')

    const input = await waitFor(() =>
      document.querySelector<HTMLInputElement>('.tree-rename-input'),
    )
    expect(input.value).toBe('未命名.md')
    await waitFor(() => (document.activeElement === input ? input : null))
    expect(document.body.textContent).not.toContain('修改标题')
    expect(
      container!.querySelector('.tab[data-tab-path="随笔/未命名.md"]'),
    ).not.toBeNull()
  })
})
