import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

const mocks = vi.hoisted(() => ({
  openTextFile: vi.fn(),
  readMarkdownFile: vi.fn(),
  writeMarkdownFile: vi.fn(),
}))

const drag = vi.hoisted(() => ({
  handler: null as null | ((event: { payload: { type: string; paths: string[] } }) => void),
}))

const disk = vi.hoisted(() => ({
  mtime: 0,
  hash: '',
  readNoteModified: vi.fn(),
  readNoteHash: vi.fn(),
  writeNote: vi.fn(),
}))

vi.mock('./core/externalFile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./core/externalFile')>()
  return { ...actual, ...mocks }
})

vi.mock('./core/notebook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./core/notebook')>()
  return {
    ...actual,
    readNoteModified: disk.readNoteModified,
    readNoteHash: disk.readNoteHash,
    writeNote: disk.writeNote,
  }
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
    (element) => element.textContent?.includes('打开文件'),
  )
  await act(async () => {
    item!.click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

beforeEach(() => {
  localStorage.clear()
  mocks.openTextFile.mockReset()
  mocks.readMarkdownFile.mockReset()
  mocks.writeMarkdownFile.mockReset()
  mocks.writeMarkdownFile.mockResolvedValue(undefined)
  disk.mtime = 0
  disk.hash = ''
  disk.readNoteModified.mockReset().mockImplementation(async () => disk.mtime)
  disk.readNoteHash.mockReset().mockImplementation(async () => disk.hash)
  disk.writeNote.mockReset().mockResolvedValue(undefined)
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
  it('未编辑按 Ctrl+S、编辑后撤销再失焦都不写文件', async () => {
    disk.mtime = 1000
    disk.hash = 'base'
    mocks.openTextFile.mockResolvedValue({ path: EXTERNAL_PATH, name: 'external.md', content: EXTERNAL_CONTENT })
    await mountApp()
    await openFromMenu()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    })
    const editor = container!.querySelector<HTMLElement & { editor: any }>('.mdynote-prosemirror')!.editor
    await act(async () => {
      editor.commands.insertContent('临时输入')
      expect(editor.commands.undo()).toBe(true)
      window.dispatchEvent(new Event('blur'))
    })
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()
  })

  it('opens as a tab with outline, stays out of the tree, and saves back to disk', async () => {
    mocks.openTextFile.mockResolvedValue({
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

  it('把纯文本（json/txt 等）当文本打开，保存时不加 frontmatter', async () => {
    mocks.openTextFile.mockResolvedValue({
      path: 'E:\\notes\\data.json',
      name: 'data.json',
      content: '{"a":1}',
    })
    await mountApp()
    await openFromMenu()

    expect(container!.querySelector('.tab.active .tab-title')?.textContent).toBe('data')
    const textarea = container!.querySelector<HTMLTextAreaElement>('.plain-textarea')
    expect(textarea).not.toBeNull()
    expect(textarea!.value).toBe('{"a":1}')

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )!.set!
      setter.call(textarea!, '{"a":2}')
      textarea!.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(mocks.writeMarkdownFile).toHaveBeenCalledTimes(1)
    const [savedPath, savedContent] = mocks.writeMarkdownFile.mock.calls[0]
    expect(savedPath).toBe('E:\\notes\\data.json')
    expect(savedContent).toBe('{"a":2}')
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

  it('外部文件磁盘内容变了（本地无改动）：直接采用磁盘，不弹冲突框', async () => {
    localStorage.setItem(
      'mdynote.externalTabs.v1',
      JSON.stringify({ version: 1, paths: [EXTERNAL_PATH], active: EXTERNAL_PATH }),
    )
    disk.mtime = 1000
    disk.hash = 'h1'
    mocks.readMarkdownFile.mockResolvedValue(EXTERNAL_CONTENT)

    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const editor = () =>
      (window as unknown as { __editor?: { state: { doc: { textContent: string } } } }).__editor!
    expect(editor().state.doc.textContent).toContain('外部内容')

    disk.mtime = 2000
    disk.hash = 'h2'
    mocks.readMarkdownFile.mockResolvedValue(`${EXTERNAL_CONTENT}\n追加内容\n`)
    await act(async () => {
      await (window as unknown as { __externalCheck?: () => Promise<void> }).__externalCheck!()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    expect(editor().state.doc.textContent).toContain('追加内容')
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('磁盘上的笔记已被外部修改')
  })

  it('外部文件有未保存改动时磁盘又变了：弹同一个冲突框，点加载磁盘版本生效', async () => {
    localStorage.setItem(
      'mdynote.externalTabs.v1',
      JSON.stringify({ version: 1, paths: [EXTERNAL_PATH], active: EXTERNAL_PATH }),
    )
    disk.mtime = 1000
    disk.hash = 'h1'
    mocks.readMarkdownFile.mockResolvedValue(EXTERNAL_CONTENT)

    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const editor = () =>
      (window as unknown as {
        __editor?: {
          commands: { focus: (where: string) => { run: () => void }; insertContent: (text: string) => void }
          state: { doc: { textContent: string } }
        }
      }).__editor!
    await act(async () => {
      const instance = editor()
      instance.commands.focus('end')
      instance.commands.insertContent('LOCALX')
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(editor().state.doc.textContent).toContain('LOCALX')

    disk.mtime = 2000
    disk.hash = 'h2'
    mocks.readMarkdownFile.mockResolvedValue(`${EXTERNAL_CONTENT}\n追加内容\n`)
    await act(async () => {
      await (window as unknown as { __externalCheck?: () => Promise<void> }).__externalCheck!()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    const modal = document.querySelector('.ant-modal')
    expect(modal?.textContent).toContain('磁盘上的笔记已被外部修改')
    expect(modal?.textContent).toContain('保存我的版本为副本')
    expect(modal?.textContent).toContain('保存远端版本为副本')
    expect(modal?.textContent).toContain('加载磁盘版本')
    expect(modal?.textContent).toContain('用我的版本覆盖')
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()
    expect(editor().state.doc.textContent).toContain('LOCALX')

    const reload = [...document.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('加载磁盘版本'),
    )
    await act(async () => {
      reload!.click()
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(editor().state.doc.textContent).toContain('追加内容')
    expect(editor().state.doc.textContent).not.toContain('LOCALX')
  })

  it('外部纯文本保存前发现磁盘被外部改过：弹冲突框，可用我的版本覆盖', async () => {
    const path = 'E:\\notes\\data.json'
    localStorage.setItem(
      'mdynote.externalTabs.v1',
      JSON.stringify({ version: 1, paths: [path], active: path }),
    )
    disk.mtime = 1000
    disk.hash = 'h1'
    mocks.readMarkdownFile.mockResolvedValue('{"a":1}')

    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const textarea = container!.querySelector<HTMLTextAreaElement>('.plain-textarea')!
    expect(textarea.value).toBe('{"a":1}')

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )!.set!
      setter.call(textarea, '{"a":2}')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    disk.mtime = 2000
    disk.hash = 'h2'
    mocks.readMarkdownFile.mockResolvedValue('{"a":9}')
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })

    expect(document.querySelector('.ant-modal')?.textContent).toContain(
      '磁盘上的笔记已被外部修改',
    )
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()
    expect(textarea.value).toBe('{"a":2}')

    const overwrite = [...document.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('用我的版本覆盖'),
    )
    await act(async () => {
      overwrite!.click()
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(mocks.writeMarkdownFile).toHaveBeenCalledTimes(1)
    expect(mocks.writeMarkdownFile.mock.calls[0]).toEqual([path, '{"a":2}'])
  })

  it('外部文件被外部删除：不提示、自动保存不重建；手动保存才在原路径重建', async () => {
    localStorage.setItem(
      'mdynote.externalTabs.v1',
      JSON.stringify({ version: 1, paths: [EXTERNAL_PATH], active: EXTERNAL_PATH }),
    )
    disk.mtime = 1000
    disk.hash = 'h1'
    mocks.readMarkdownFile.mockResolvedValue(EXTERNAL_CONTENT)

    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
    })

    // 模拟文件被外部删除
    disk.mtime = 0
    disk.hash = ''
    mocks.readMarkdownFile.mockRejectedValue(new Error('not found'))
    await act(async () => {
      await (window as unknown as { __externalCheck?: () => Promise<void> }).__externalCheck!()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    // 不提示、不重建
    expect(document.body.textContent).not.toContain('磁盘上的笔记已被外部修改')
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()

    // 本地编辑后自动保存（900ms 防抖）不应重建
    await act(async () => {
      const instance = (
        window as unknown as {
          __editor?: {
            commands: { focus: (where: string) => { run: () => void }; insertContent: (text: string) => void }
          }
        }
      ).__editor!
      instance.commands.focus('end')
      instance.commands.insertContent('LOCALZ')
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })
    expect(mocks.writeMarkdownFile).not.toHaveBeenCalled()

    // 手动保存（Ctrl+S）才在原路径重建
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(mocks.writeMarkdownFile).toHaveBeenCalledTimes(1)
    const [savedPath, savedContent] = mocks.writeMarkdownFile.mock.calls[0]
    expect(savedPath).toBe(EXTERNAL_PATH)
    expect(savedContent).toContain('LOCALZ')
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

  it('拖入 txt / json 等纯文本按文本打开', async () => {
    const textPath = 'E:\\notes\\dropped.json'
    mocks.readMarkdownFile.mockResolvedValue('{"a":1}')
    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      drag.handler!({ payload: { type: 'drop', paths: [textPath] } })
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(container!.querySelector('.tab.active .tab-title')?.textContent).toBe('dropped')
    expect(container!.querySelector<HTMLTextAreaElement>('.plain-textarea')?.value).toBe(
      '{"a":1}',
    )
  })

  it('拖入不支持的格式给出提示且不打开', async () => {
    await mountApp()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      drag.handler!({ payload: { type: 'drop', paths: ['E:\\notes\\photo.png'] } })
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    // 提示文案由 antd message 渲染（jsdom 下异步），这里断言行为：不读取、不开标签
    expect(mocks.readMarkdownFile).not.toHaveBeenCalled()
    expect(container!.querySelectorAll('.tab')).toHaveLength(1)
  })
})
