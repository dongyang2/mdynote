import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

// 移动端启动/搜索会用到的 Tauri 命令，jsdom 里全部打桩。
const invokeMock = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))

import MobileApp from './MobileApp'

let root: Root | null = null
let container: HTMLDivElement | null = null

const ENTRIES = [
  {
    path: '笔记/旅行.md',
    name: '旅行.md',
    title: '旅行',
    kind: 'note',
    id: 'id-1',
    created: 1,
    modified: 1,
  },
  {
    path: '笔记/菜谱.md',
    name: '菜谱.md',
    title: '菜谱',
    kind: 'note',
    id: 'id-2',
    created: 2,
    modified: 2,
  },
]

const BODIES: Record<string, string> = {
  '笔记/旅行.md': '# 旅行\n\n这次去了海边，带了相机。',
  '笔记/菜谱.md': '# 菜谱\n\n红烧肉：先放**糖**，再放酱油。',
}

function stubInvoke() {
  invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    switch (command) {
      case 'load_notebook_root':
        return 'root'
      case 'is_debug_build':
        return false
      case 'scan_notebook':
        return { root: 'root', name: 'notes', entries: ENTRIES }
      case 'read_workspace_file':
        return null
      case 'read_note':
        return BODIES[String(args?.path)] ?? ''
      case 'note_hash_text':
        return `hash-${String(args?.content ?? '').length}`
      default:
        return null
    }
  })
}

async function flush(ms = 80) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

async function mountApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  ;(
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(container)
  await act(async () => {
    root!.render(<MobileApp />)
  })
  // 启动流程：读 root → 扫描 → 列表
  await flush(120)
  await flush(120)
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
  window.localStorage.clear()
  invokeMock.mockReset()
})

describe('安卓全局搜索', () => {
  it('正文命中：标题/路径不匹配的词，也能搜到正文并显示片段', async () => {
    stubInvoke()
    await mountApp()

    // 列表已出来
    expect(document.body.textContent ?? '').toContain('旅行')
    expect(document.body.textContent ?? '').toContain('菜谱')

    const input = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[placeholder*="搜索标题"]'),
    )[0]
    expect(input).toBeTruthy()

    await act(async () => {
      setInputValue(input, '海边')
    })
    // 等后台索引读完两篇
    await flush(150)
    await flush(150)

    const text = document.body.textContent ?? ''
    expect(text).toContain('旅行')
    expect(text).toContain('海边')
    expect(text).toContain('正文')
    // 标题命中的另一篇不该出现在结果里
    expect(text).not.toContain('红烧肉')
  })

  it('搜 Markdown 标记不命中（搜索的是渲染后的文字），点正文命中会打开笔记并高亮', async () => {
    stubInvoke()
    await mountApp()

    const input = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[placeholder*="搜索标题"]'),
    )[0]

    // ** 是 Markdown 标记，渲染后文字里没有，不该命中菜谱
    await act(async () => {
      setInputValue(input, '**')
    })
    await flush(150)
    await flush(150)
    expect(document.body.textContent ?? '').not.toContain('红烧肉')

    // 搜「糖」（正文里是 **糖**）：命中正文
    await act(async () => {
      setInputValue(input, '糖')
    })
    await flush(150)
    await flush(150)
    const results = Array.from(document.querySelectorAll('button')).filter(
      (button) => button.textContent?.includes('正文') && button.textContent?.includes('菜谱'),
    )
    expect(results.length).toBeGreaterThan(0)

    await act(async () => {
      results[0].click()
    })
    await flush(150)
    await flush(150)

    // 打开了菜谱这篇；正文高亮装饰由 SearchHighlight 画出来
    const editor = document.querySelector('.mdynote-prosemirror')
    expect(editor?.textContent ?? '').toContain('红烧肉')
    expect(document.querySelectorAll('.search-hit').length).toBeGreaterThan(0)
    // 搜索跳转只读浏览态：不进编辑态（不出工具栏、编辑器不聚焦）
    expect(document.querySelector('.mobile-editor-toolbar')).toBeNull()
    expect(document.activeElement?.className ?? '').not.toContain('ProseMirror')
    const readPaths = invokeMock.mock.calls
      .filter((call) => call[0] === 'read_note')
      .map((call) => String((call[1] as { path?: string } | undefined)?.path))
    expect(readPaths).toContain('笔记/菜谱.md')
  })
})
