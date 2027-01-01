import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from './App'
import { loadExternalTabsSession, saveExternalTabsSession } from './core/externalFile'

const mocks = vi.hoisted(() => ({
  scan: vi.fn(), watch: vi.fn(), read: vi.fn(async (path: string) => `# ${path.slice(-4)}`),
  queue: vi.fn(), callbacks: new Map<string, () => void>(),
  drop: undefined as undefined | ((event: { payload: { type: string; paths: string[] } }) => void),
}))
vi.mock('./core/desktopWindow', async importOriginal => ({
  ...await importOriginal<typeof import('./core/desktopWindow')>(), desktopRole: () => 'files',
}))
vi.mock('./core/notebook', async importOriginal => ({
  ...await importOriginal<typeof import('./core/notebook')>(),
  scanNotebook: mocks.scan, startNotebookWatch: mocks.watch,
  setExternalWatchFiles: async () => {}, readNoteModified: async () => 10, readNoteHash: async () => 'base',
}))
vi.mock('./core/externalFile', async importOriginal => ({
  ...await importOriginal<typeof import('./core/externalFile')>(),
  takePendingOpenFiles: mocks.queue, readMarkdownFile: mocks.read,
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, cb: () => void) => {
    mocks.callbacks.set(name, cb)
    return () => mocks.callbacks.delete(name)
  },
}))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({ onDragDropEvent: async (cb: typeof mocks.drop) => {
    mocks.drop = cb
    return () => { mocks.drop = undefined }
  } }),
}))

it('独立窗口不恢复笔记区；关联、拖入共用标签，重复打开只激活，不覆盖主窗口会话', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} })
  const main = 'E:\\main.md', a = 'E:\\笔记 A.md', b = 'E:\\B.markdown'
  localStorage.setItem('mdynote.notebookRoot', 'E:\\notebook')
  saveExternalTabsSession({ paths: [main], active: main })
  mocks.queue.mockResolvedValueOnce([a]).mockResolvedValueOnce(['\\\\?\\E:\\笔记 A.md'])
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const active = () => host.querySelector<HTMLElement>('.tab.active')?.dataset.tabPath
  try {
    await act(async () => { root.render(<App />) })
    expect(active()).toBe(a)
    expect(host.querySelector('.sidebar, .notebook-guide')).toBeNull()
    expect(mocks.scan).not.toHaveBeenCalled()
    expect(mocks.watch).not.toHaveBeenCalled()
    await act(async () => { mocks.drop!({ payload: { type: 'drop', paths: [b] } }) })
    expect(active()).toBe(b)
    await act(async () => { mocks.callbacks.get('open-file-request')!() })
    expect(active()).toBe(a)
    expect(mocks.read).toHaveBeenCalledTimes(2)
    expect(loadExternalTabsSession(true)).toEqual({ paths: [a, b], active: a })
    expect(loadExternalTabsSession()).toEqual({ paths: [main], active: main })
  } finally {
    await act(async () => root.unmount())
    host.remove()
    localStorage.clear()
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  }
})
