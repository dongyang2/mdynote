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

function firePointer(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  x = 0,
  y = 0,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
  })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  target.dispatchEvent(event)
}

function treeTitle(path: string): HTMLElement | null {
  return container!.querySelector<HTMLElement>(
    `.sidebar .tree-title[data-tree-path="${path}"]`,
  )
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

describe('文件树拖拽移动笔记', () => {
  it('移动当前笔记后同步树、标签和活动路径', async () => {
    await mountApp()
    const note = container!.querySelector(
      '.sidebar .tree-title[data-tree-path="随笔/第一篇.md"]',
    )
    const folder = container!.querySelector(
      '.sidebar .tree-title[data-tree-path="归档"]',
    )
    expect(note).not.toBeNull()
    expect(folder).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="随笔/第一篇.md"]'),
    ).not.toBeNull()

    await act(async () => {
      firePointer(note!, 'pointerdown')
      firePointer(folder!, 'pointermove', 10, 10)
      firePointer(folder!, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(
      container!.querySelector(
        '.sidebar .tree-title[data-tree-path="归档/第一篇.md"]',
      ),
    ).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="归档/第一篇.md"]'),
    ).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="随笔/第一篇.md"]'),
    ).toBeNull()

    const activeTab = container!.querySelector('.tab.active')
    expect(activeTab?.getAttribute('data-tab-path')).toBe('归档/第一篇.md')
    expect(activeTab?.textContent).toContain('第一篇：颜色与字号')
    // 正文不重新加载，移动后编辑状态保持不变。
    expect(container!.querySelector('.mdynote-prosemirror')?.textContent).toContain(
      '第一篇：颜色与字号',
    )
  })

  it('拖回原目录不改变路径', async () => {
    await mountApp()
    const note = container!.querySelector(
      '.sidebar .tree-title[data-tree-path="随笔/第一篇.md"]',
    )
    const currentFolder = container!.querySelector(
      '.sidebar .tree-title[data-tree-path="随笔"]',
    )
    await act(async () => {
      firePointer(note!, 'pointerdown')
      firePointer(currentFolder!, 'pointermove', 10, 10)
      firePointer(currentFolder!, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(
      container!.querySelector(
        '.sidebar .tree-title[data-tree-path="随笔/第一篇.md"]',
      ),
    ).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="随笔/第一篇.md"]'),
    ).not.toBeNull()
  })
})

describe('文件树拖拽自动展开', () => {
  async function collapseFolder(path: string) {
    await act(async () => {
      treeTitle(path)!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }

  it('在折叠目录上停留 0.3s 自动展开，可继续拖入第二层', async () => {
    await mountApp()
    await collapseFolder('归档')
    expect(treeTitle('归档/旧项目.md')).toBeNull()

    await act(async () => {
      firePointer(treeTitle('随笔/第一篇.md')!, 'pointerdown')
      firePointer(treeTitle('归档')!, 'pointermove', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 380))
    })
    // 自动展开后才能看到归档里的文件
    expect(treeTitle('归档/旧项目.md')).not.toBeNull()

    await act(async () => {
      firePointer(treeTitle('归档/旧项目.md')!, 'pointermove', 20, 20)
      firePointer(treeTitle('归档/旧项目.md')!, 'pointerup', 20, 20)
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(treeTitle('归档/第一篇.md')).not.toBeNull()
    // 放进了自动展开的目录，保持展开
    expect(treeTitle('归档/旧项目.md')).not.toBeNull()
  })

  it('未放入自动展开目录时，拖拽结束后恢复折叠', async () => {
    await mountApp()
    await collapseFolder('归档')

    await act(async () => {
      firePointer(treeTitle('随笔/第一篇.md')!, 'pointerdown')
      firePointer(treeTitle('归档')!, 'pointermove', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 380))
    })
    expect(treeTitle('归档/旧项目.md')).not.toBeNull()

    const tree = container!.querySelector('.ant-tree') as HTMLElement
    await act(async () => {
      firePointer(tree, 'pointermove', 30, 800)
      firePointer(tree, 'pointerup', 30, 800)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    // 落到了根目录，自动展开的归档收回
    expect(treeTitle('第一篇.md')).not.toBeNull()
    expect(treeTitle('归档/旧项目.md')).toBeNull()
  })
})

describe('文件树撤销移动', () => {
  async function moveFirstNote() {
    await mountApp()
    await act(async () => {
      firePointer(treeTitle('随笔/第一篇.md')!, 'pointerdown')
      firePointer(treeTitle('归档')!, 'pointermove', 10, 10)
      firePointer(treeTitle('归档')!, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(treeTitle('归档/第一篇.md')).not.toBeNull()
  }

  it('Ctrl+Z 在文件树获得焦点时撤销移动', async () => {
    await moveFirstNote()
    const pane = container!.querySelector<HTMLElement>('.sidebar-inner')!
    await act(async () => {
      pane.focus()
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(treeTitle('随笔/第一篇.md')).not.toBeNull()
    expect(treeTitle('归档/第一篇.md')).toBeNull()
  })

  it('右键菜单可以撤销移动', async () => {
    await moveFirstNote()
    await act(async () => {
      treeTitle('归档/第一篇.md')!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 120 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const item = [...document.querySelectorAll<HTMLElement>('.ant-dropdown-menu-item')].find(
      (element) => element.textContent?.includes('撤销移动'),
    )
    expect(item).toBeDefined()
    await act(async () => {
      item!.click()
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(treeTitle('随笔/第一篇.md')).not.toBeNull()
    expect(treeTitle('归档/第一篇.md')).toBeNull()
  })
})

describe('文件树拖拽移动文件夹', () => {
  it('把文件夹拖进另一个文件夹并同步标签和活动路径', async () => {
    await mountApp()
    await act(async () => {
      firePointer(treeTitle('随笔')!, 'pointerdown')
      firePointer(treeTitle('归档')!, 'pointermove', 10, 10)
      firePointer(treeTitle('归档')!, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    expect(treeTitle('归档/随笔')).not.toBeNull()
    expect(treeTitle('归档/随笔/第一篇.md')).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="归档/随笔/第一篇.md"]'),
    ).not.toBeNull()
    expect(
      container!.querySelector('.tab[data-tab-path="随笔/第一篇.md"]'),
    ).toBeNull()
  })

  it('Ctrl+Z 撤销文件夹移动，恢复原路径', async () => {
    await mountApp()
    await act(async () => {
      firePointer(treeTitle('随笔')!, 'pointerdown')
      firePointer(treeTitle('归档')!, 'pointermove', 10, 10)
      firePointer(treeTitle('归档')!, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(treeTitle('归档/随笔')).not.toBeNull()

    const pane = container!.querySelector<HTMLElement>('.sidebar-inner')!
    await act(async () => {
      pane.focus()
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(treeTitle('随笔')).not.toBeNull()
    expect(treeTitle('归档/随笔')).toBeNull()
    expect(treeTitle('随笔/第一篇.md')).not.toBeNull()
  })
})
