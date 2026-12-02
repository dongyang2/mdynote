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

function treeTitle(path: string): HTMLElement | null {
  return container!.querySelector<HTMLElement>(
    `.sidebar .tree-title[data-tree-path="${path}"]`,
  )
}

function click(element: Element) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('文件树定位按钮', () => {
  it('展开当前活动笔记的折叠目录并高亮该文件', async () => {
    await mountApp()

    // 先折叠「随笔」，当前笔记随之从树里消失。
    await act(async () => {
      click(treeTitle('随笔')!)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(treeTitle('随笔/第一篇.md')).toBeNull()

    await act(async () => {
      container!
        .querySelector<HTMLButtonElement>('button[title="定位当前笔记"]')!
        .click()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    const row = treeTitle('随笔/第一篇.md')
    expect(row).not.toBeNull()
    expect(
      row!.closest('.ant-tree-treenode')?.classList.contains('ant-tree-treenode-selected'),
    ).toBe(true)
  })

  it('点击文件夹后定位会把高亮切回活动标签', async () => {
    await mountApp()
    await act(async () => {
      click(treeTitle('归档')!)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(
      treeTitle('归档')!.closest('.ant-tree-treenode')?.classList.contains(
        'ant-tree-treenode-selected',
      ),
    ).toBe(true)

    await act(async () => {
      container!
        .querySelector<HTMLButtonElement>('button[title="定位当前笔记"]')!
        .click()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(
      treeTitle('随笔/第一篇.md')!
        .closest('.ant-tree-treenode')
        ?.classList.contains('ant-tree-treenode-selected'),
    ).toBe(true)
  })
})
