import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

const mocks = vi.hoisted(() => ({
  openMarkdownFile: vi.fn(),
  readMarkdownFile: vi.fn(),
  writeMarkdownFile: vi.fn(),
}))

const drag = vi.hoisted(() => ({
  handler: null as null | ((event: { payload: { type: string; paths: string[] } }) => void),
}))

vi.mock('./core/externalFile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./core/externalFile')>()
  return { ...actual, ...mocks }
})

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (
      handler: (event: { payload: { type: string; paths: string[] } }) => void,
    ) => {
      drag.handler = handler
      return () => {
        drag.handler = null
      }
    },
  }),
}))

const EXTERNAL_PATH = 'E:\\notes\\external.md'
const EXTERNAL_CONTENT = '---\ntitle: 外部标题\n---\n\n# 正文标题\n\n外部内容\n'

let root: Root | null = null
let container: HTMLDivElement | null = null

function mountApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  root = createRoot(container)
  return act(async () => {
    root!.render(<App />)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function unmountApp() {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container = null
  document.body.innerHTML = ''
}

async function openFromMenu() {
  await act(async () => {
    container!.querySelector<HTMLButtonElement>('.brand')!.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const item = [...document.querySelectorAll<HTMLElement>('.ant-dropdown-menu-item')].find(
    (element) => element.textContent?.includes('打开 Markdown 文件'),
  )
  await act(async () => {
    item!.click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

beforeEach(() => {
  localStorage.clear()
  mocks.openMarkdownFile.mockReset()
  mocks.readMarkdownFile.mockReset()
  mocks.writeMarkdownFile.mockReset()
  mocks.writeMarkdownFile.mockResolvedValue(undefined)
  drag.handler = null
  Object.defineProperty(window, '__TAURI_INTERNALS__', {
    configurable: true,
    value: {},
  })
})

afterEach(async () => {
  await unmountApp()
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  vi.restoreAllMocks()
})

describe('external Markdown tabs', () => {
  it('opens as a tab with outline, stays out of the tree, and saves back to disk', async () => {
    mocks.openMarkdownFile.mockResolvedValue({
      path: EXTERNAL_PATH,
      name: 'external.md',
      content: EXTERNAL_CONTENT,
    })
    await mountApp()
    await openFromMenu()

    expect(container!.querySelectorAll('.tab')).toHaveLength(2)
    expect(container!.querySelector('.tab.active .tab-title')?.textContent).toBe('外部标题')
    expect(container!.querySelector('.outline')?.textContent).toContain('正文标题')
    expect(container!.querySelector('.ant-tree')?.textContent).not.toContain('external')

    await act(async () => {
      const dom = container!.querySelector<HTMLElement & { editor: any }>(
        '.mdynote-prosemirror',
      )!
      dom.editor.chain().focus('end').insertContent('（编辑）').run()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(mocks.writeMarkdownFile).toHaveBeenCalledTimes(1)
    const [savedPath, savedContent] = mocks.writeMarkdownFile.mock.calls[0]
    expect(savedPath).toBe(EXTERNAL_PATH)
    expect(savedContent).toContain('title: 外部标题')
    expect(savedContent).toContain('（编辑）')
  })

  it('restores remembered files and silently skips missing paths', async () => {
    localStorage.setItem(
      'mdynote.externalTabs.v1',
      JSON.stringify({
        version: 1,
        paths: [EXTERNAL_PATH, 'E:\\notes\\gone.md'],
        active: EXTERNAL_PATH,
      }),
    )
    mocks.readMarkdownFile.mockImplementation(async (path: string) => {
      if (path === EXTERNAL_PATH) return EXTERNAL_CONTENT
      throw new Error('not found')
    })

    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    expect(container!.querySelector('.tab.active .tab-title')?.textContent).toBe('外部标题')
    expect(container!.querySelectorAll('.tab')).toHaveLength(2)
    expect(container!.textContent).not.toContain('打开文件失败')
    expect(document.body.textContent).not.toContain('not found')
  })

  it('opens a dropped Markdown file as a tab', async () => {
    mocks.readMarkdownFile.mockResolvedValue(EXTERNAL_CONTENT)
    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(drag.handler).not.toBeNull()

    await act(async () => {
      drag.handler!({
        payload: { type: 'drop', paths: [EXTERNAL_PATH] },
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container!.querySelector('.tab.active .tab-title')?.textContent).toBe('外部标题')
    expect(mocks.readMarkdownFile).toHaveBeenCalledWith(EXTERNAL_PATH)
  })
})
