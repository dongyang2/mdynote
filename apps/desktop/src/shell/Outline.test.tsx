import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Outline } from './Outline'
import type { HeadingInfo } from '../editor/editorState'

const headings: HeadingInfo[] = [
  { level: 1, text: '总览', pos: 0 },
  { level: 2, text: '细节', pos: 20 },
  { level: 2, text: '细节', pos: 40 },
]

let root: Root | null = null
let container: HTMLDivElement | null = null

async function render(
  items: HeadingInfo[],
  activePos: number | null,
  options: {
    notePath?: string
    collapsedKeys?: string[]
    defaultCollapsed?: boolean
    onCollapsedChange?: (keys: string[]) => void
  } = {},
) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  if (!container) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  }
  await act(async () => {
    root!.render(
      <Outline
        editor={{} as never}
        headings={items}
        activePos={activePos}
        activeColor="#2f6fed"
        width={240}
        visible
        onToggle={() => {}}
        notePath={options.notePath ?? 'x.md'}
        collapsedKeys={
          'collapsedKeys' in options ? options.collapsedKeys : []
        }
        defaultCollapsed={options.defaultCollapsed ?? false}
        onCollapsedChange={options.onCollapsedChange ?? (() => {})}
      />,
    )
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

describe('大纲', () => {
  it('标题位置平移不会重建行元素', async () => {
    await render(headings, 0)
    const firstRow = container!.querySelectorAll('.outline-item')[0]
    expect(firstRow).not.toBeNull()

    // 模拟在标题上方输入：所有 pos 平移
    await render(
      headings.map((heading) => ({ ...heading, pos: heading.pos + 7 })),
      7,
    )

    expect(container!.querySelectorAll('.outline-item')[0]).toBe(firstRow)
  })

  it('高亮章节没变时不重复滚动大纲', async () => {
    const scrollSpy = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollSpy,
    })

    await render(headings, 0)
    const callsAfterFirst = scrollSpy.mock.calls.length

    // pos 平移，但高亮章节仍是同一个标题
    await render(
      headings.map((heading) => ({ ...heading, pos: heading.pos + 7 })),
      7,
    )
    expect(scrollSpy.mock.calls.length).toBe(callsAfterFirst)

    // 切换到另一个标题时才应该再滚一次
    await render(
      headings.map((heading) => ({ ...heading, pos: heading.pos + 7 })),
      27,
    )
    expect(scrollSpy.mock.calls.length).toBeGreaterThan(callsAfterFirst)
  })
})

describe('大纲折叠记忆', () => {
  it('切换标签、标题还没解析出来时不初始化，避免覆盖已保存状态', async () => {
    const onCollapsedChange = vi.fn()
    await render([], null, {
      notePath: 'b.md',
      collapsedKeys: ['h1-旧笔记'],
      onCollapsedChange,
    })
    expect(onCollapsedChange).not.toHaveBeenCalled()
  })

  it('旧标题 id 对不上时也不重置当前笔记的折叠记录', async () => {
    const onCollapsedChange = vi.fn()
    await render(headings, 0, {
      notePath: 'b.md',
      collapsedKeys: ['h2-另一篇的标题'],
      onCollapsedChange,
    })
    expect(onCollapsedChange).not.toHaveBeenCalled()
  })

  it('没有记录时按设置初始化，旧版数字 pos 记录迁移成稳定 id', async () => {
    const onCollapsedChange = vi.fn()
    await render(headings, 0, {
      notePath: 'a.md',
      collapsedKeys: undefined,
      onCollapsedChange,
    })
    expect(onCollapsedChange).toHaveBeenCalledWith([])

    const legacy = vi.fn()
    await render(headings, 0, {
      notePath: 'a.md',
      collapsedKeys: ['0', '20'],
      defaultCollapsed: true,
      onCollapsedChange: legacy,
    })
    expect(legacy).toHaveBeenCalledWith([
      'h1-总览',
      'h2-细节',
      'h2-细节~1',
    ])
  })

  it('折叠/展开只更新当前可见的 id，顺手清掉过期 id', async () => {
    const onCollapsedChange = vi.fn()
    await render(headings, 0, {
      notePath: 'a.md',
      collapsedKeys: ['h2-已删除'],
      onCollapsedChange,
    })
    const toggle = container!.querySelector<HTMLButtonElement>('.outline-toggle')
    expect(toggle).not.toBeNull()
    await act(async () => {
      toggle!.click()
    })
    expect(onCollapsedChange).toHaveBeenCalledWith(['h1-总览'])
  })
})
