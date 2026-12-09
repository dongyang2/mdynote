import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { message } from 'antd'
import { Sidebar } from './Sidebar'
import { buildTree, MOCK_ITEMS, type WorkspaceItem } from '../core/mockWorkspace'

const UNSUPPORTED_ITEMS = [
  ...MOCK_ITEMS,
  {
    path: '随笔/资料.pdf',
    kind: 'file' as const,
    title: '资料.pdf',
    created: '2024-08-01T10:00:00+08:00',
    modified: '2024-08-01T10:00:00+08:00',
  },
]

let root: Root | null = null
let container: HTMLDivElement | null = null

async function renderSidebar(
  options: {
    activePath?: string
    expandedKeys?: string[]
    onOpen?: (path: string) => void
    canUndoMove?: boolean
    onUndoMove?: () => void
    items?: WorkspaceItem[]
  } = {},
) {
  const onOpen = options.onOpen ?? vi.fn()
  const onUndoMove = options.onUndoMove ?? vi.fn()
  const treeItems = options.items ?? UNSUPPORTED_ITEMS
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  const onMoveNote = vi.fn()
  const onExpandedKeysChange = vi.fn()
  const expandedKeys =
    options.expandedKeys ??
    UNSUPPORTED_ITEMS.filter((item) => item.kind === 'folder').map((item) => item.path)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(
      <Sidebar
        treeData={buildTree(treeItems)}
        items={treeItems}
        activePath={options.activePath ?? '随笔/第一篇.md'}
        sortKey="created"
        sortOrder="desc"
        onSortKeyChange={vi.fn()}
        onSortOrderToggle={vi.fn()}
        onOpen={onOpen}
        onGlobalSearch={vi.fn()}
        onNewNote={vi.fn()}
        onNewFolder={vi.fn()}
        onNewFromTemplate={vi.fn()}
        onSaveAs={vi.fn()}
        onReveal={vi.fn()}
        onRenameEntry={vi.fn(async () => true)}
        renameRequest={null}
        onDelete={vi.fn()}
        onMoveNote={onMoveNote}
        canUndoMove={options.canUndoMove ?? false}
        onUndoMove={onUndoMove}
        onRefresh={vi.fn()}
        expandedKeys={expandedKeys}
        onExpandedKeysChange={onExpandedKeysChange}
      />,
    )
  })
  return { onMoveNote, onExpandedKeysChange, onOpen, onUndoMove }
}

function locateButton(): HTMLButtonElement {
  const button = container!.querySelector<HTMLButtonElement>(
    'button[title="定位当前笔记"]',
  )
  expect(button).not.toBeNull()
  return button!
}

function selectedTreePath(): string | null {
  return (
    container!.querySelector<HTMLElement>(
      '.ant-tree-treenode-selected .tree-title',
    )?.dataset.treePath ?? null
  )
}

function findTitle(text: string): HTMLElement {
  const titles = Array.from(container!.querySelectorAll<HTMLElement>('.tree-title'))
  const target = titles.find((element) => element.textContent?.includes(text))
  expect(target).toBeTruthy()
  return target!
}

function firePointer(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  x = 0,
  y = 0,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
  })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  target.dispatchEvent(event)
}

function rightClickByText(text: string) {
  const titles = Array.from(container!.querySelectorAll<HTMLElement>('.tree-title'))
  const target = titles.find((element) => element.textContent?.includes(text))
  expect(target).toBeTruthy()
  target!.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 120 }),
  )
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

describe('Sidebar context menu', () => {
  it('文件夹菜单有新建文件，没有另存为', async () => {
    await renderSidebar()
    await act(async () => {
      rightClickByText('随笔')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.body.textContent).toContain('新建文件')
    expect(document.body.textContent).toContain('新建文件夹')
    expect(document.body.textContent).not.toContain('另存为')
  })

  it('空白处右键只有新建文件/文件夹，没有浏览器菜单项', async () => {
    await renderSidebar()
    const blank = container!.querySelector('.sidebar-inner') as HTMLElement
    await act(async () => {
      blank.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 60, clientY: 260 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(document.body.textContent).toContain('新建文件')
    expect(document.body.textContent).toContain('新建文件夹')
    expect(document.body.textContent).toContain('刷新')
    expect(document.body.textContent).not.toContain('检查')
    expect(document.body.textContent).not.toContain('打印')
  })

  it('文件菜单有另存为和在文件系统中显示', async () => {
    await renderSidebar()
    await act(async () => {
      rightClickByText('第一篇：颜色与字号')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.body.textContent).toContain('另存为')
    expect(document.body.textContent).toContain('在文件系统中显示')
  })
})

describe('Sidebar 拖拽移动笔记', () => {
  it('拖到文件夹行时移动进该文件夹', async () => {
    const { onMoveNote } = await renderSidebar()
    await act(async () => {
      firePointer(findTitle('第一篇：颜色与字号'), 'pointerdown')
      firePointer(findTitle('归档'), 'pointermove', 10, 10)
      firePointer(findTitle('归档'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).toHaveBeenCalledWith('随笔/第一篇.md', '归档')
  })

  it('拖到笔记行时移动进该笔记所在文件夹', async () => {
    const { onMoveNote } = await renderSidebar()
    await act(async () => {
      firePointer(findTitle('第一篇：颜色与字号'), 'pointerdown')
      firePointer(findTitle('旧项目'), 'pointermove', 10, 10)
      firePointer(findTitle('旧项目'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).toHaveBeenCalledWith('随笔/第一篇.md', '归档')
  })

  it('拖到树空白处时移动到根目录', async () => {
    const { onMoveNote } = await renderSidebar()
    const tree = container!.querySelector('.ant-tree') as HTMLElement
    await act(async () => {
      firePointer(findTitle('第一篇：颜色与字号'), 'pointerdown')
      firePointer(tree, 'pointermove', 10, 10)
      firePointer(tree, 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).toHaveBeenCalledWith('随笔/第一篇.md', '')
  })

  it('拖回原文件夹时不触发移动', async () => {
    const { onMoveNote } = await renderSidebar()
    await act(async () => {
      firePointer(findTitle('第一篇：颜色与字号'), 'pointerdown')
      firePointer(findTitle('随笔'), 'pointermove', 10, 10)
      firePointer(findTitle('随笔'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).not.toHaveBeenCalled()
  })

  it('文件夹可以拖到其他文件夹', async () => {
    const { onMoveNote } = await renderSidebar()
    await act(async () => {
      firePointer(findTitle('随笔'), 'pointerdown')
      firePointer(findTitle('归档'), 'pointermove', 10, 10)
      firePointer(findTitle('归档'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).toHaveBeenCalledWith('随笔', '归档')
  })

  it('文件夹不能拖进自己或自己的子文件夹', async () => {
    const { onMoveNote } = await renderSidebar()
    await act(async () => {
      firePointer(findTitle('随笔'), 'pointerdown')
      firePointer(findTitle('第一篇：颜色与字号'), 'pointermove', 10, 10)
      firePointer(findTitle('第一篇：颜色与字号'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onMoveNote).not.toHaveBeenCalled()
  })

  it('移动开始后给源行和目标行加高亮 class', async () => {
    await renderSidebar()
    const note = findTitle('第一篇：颜色与字号')
    await act(async () => {
      firePointer(note, 'pointerdown')
      firePointer(findTitle('归档'), 'pointermove', 10, 10)
    })
    expect(note.classList.contains('tree-drag-source')).toBe(true)
    expect(document.body.classList.contains('tree-dragging')).toBe(true)
    expect(document.querySelector('.tree-drop-hover')).not.toBeNull()
    await act(async () => {
      firePointer(findTitle('归档'), 'pointerup', 10, 10)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.body.classList.contains('tree-dragging')).toBe(false)
    expect(document.querySelector('.tree-drop-hover')).toBeNull()
  })
})

describe('Sidebar 定位当前活动笔记', () => {
  it('展开该笔记的所有祖先文件夹', async () => {
    const { onExpandedKeysChange } = await renderSidebar({ expandedKeys: [] })
    await act(async () => {
      locateButton().click()
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(onExpandedKeysChange).toHaveBeenCalledWith(['随笔'])
  })

  it('把选中高亮切回当前活动笔记', async () => {
    await renderSidebar()
    // 先点文件夹，让焦点离开当前笔记
    await act(async () => {
      findTitle('随笔').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selectedTreePath()).toBe('随笔')
    await act(async () => {
      locateButton().click()
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(selectedTreePath()).toBe('随笔/第一篇.md')
  })

  it('根目录笔记不需要展开文件夹，仍然选中', async () => {
    const { onExpandedKeysChange } = await renderSidebar({
      activePath: '随手记.md',
      expandedKeys: [],
    })
    await act(async () => {
      locateButton().click()
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(onExpandedKeysChange).not.toHaveBeenCalled()
    expect(selectedTreePath()).toBe('随手记.md')
  })

  it('活动标签不在文件树中时给出提示', async () => {
    await renderSidebar({ activePath: 'E:\\notes\\external.md' })
    await act(async () => {
      locateButton().click()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(document.body.textContent).toContain('当前标签不在文件目录中')
  })
})

describe('Sidebar unsupported files', () => {
  it('selects and highlights unsupported files without opening them', async () => {
    const { onOpen } = await renderSidebar()
    await act(async () => {
      findTitle('资料.pdf').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(selectedTreePath()).toBe('随笔/资料.pdf')
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('shows a warning when double-clicking an unsupported file', async () => {
    const warning = vi.spyOn(message, 'warning').mockImplementation(() => undefined as never)
    await renderSidebar()
    await act(async () => {
      findTitle('资料.pdf').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      findTitle('资料.pdf').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(warning).toHaveBeenCalledWith('不支持打开此格式的文件')
    warning.mockRestore()
  })

  it('file context menu has no save-as entry', async () => {
    await renderSidebar()
    await act(async () => {
      rightClickByText('资料.pdf')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.body.textContent).toContain('在文件系统中显示')
    expect(document.body.textContent).not.toContain('另存为')
  })
})

describe('Sidebar undo move', () => {
  it('calls undo on Ctrl+Z when the tree panel has focus', async () => {
    const { onUndoMove } = await renderSidebar({ canUndoMove: true })
    const pane = container!.querySelector<HTMLElement>('.sidebar-inner')!
    await act(async () => {
      pane.focus()
      pane.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onUndoMove).toHaveBeenCalledTimes(1)
  })

  it('shows undo in the context menu when history is available', async () => {
    const onUndoMove = vi.fn()
    await renderSidebar({ canUndoMove: true, onUndoMove })
    await act(async () => {
      rightClickByText('资料.pdf')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const item = [...document.querySelectorAll<HTMLElement>('.ant-dropdown-menu-item')].find(
      (element) => element.textContent?.includes('撤销移动'),
    )
    expect(item).toBeDefined()
    await act(async () => {
      item!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onUndoMove).toHaveBeenCalledTimes(1)
  })
})

describe('Sidebar folder expansion memory', () => {
  it('collapsing a parent keeps hidden child expansion state', async () => {
    const items: WorkspaceItem[] = [
      { path: 'A', kind: 'folder', title: 'A', created: '', modified: '' },
      { path: 'A/B', kind: 'folder', title: 'B', created: '', modified: '' },
      { path: 'A/B/note.md', kind: 'note', title: 'note', created: '', modified: '' },
    ]
    const { onExpandedKeysChange } = await renderSidebar({
      items,
      expandedKeys: ['A', 'A/B'],
    })
    await act(async () => {
      findTitle('A').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onExpandedKeysChange).toHaveBeenCalledWith(['A/B'])
  })
})
