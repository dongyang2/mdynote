import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

// 移动端启动时会 invoke 这几个命令，jsdom 里没有 Tauri，全部用桩替代。
const invokeMock = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))

import MobileApp from './MobileApp'
import { WELCOME_MOBILE_TITLE } from './welcomeMobile'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mountApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  ;(
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(container)
  await act(async () => {
    root!.render(<MobileApp />)
    // 等启动 effect：读 root → 排队欢迎页 → 编辑器就绪后 setContent
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

function commandsCalled(): string[] {
  return invokeMock.mock.calls.map((call) => String(call[0]))
}

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  document.body.innerHTML = ''
  invokeMock.mockReset()
})

describe('安卓首启欢迎页', () => {
  it('没有上次笔记区时，直接显示手机版欢迎页并露出「打开笔记区」', async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'load_notebook_root') return null
      if (command === 'is_debug_build') return false
      return null
    })

    await mountApp()

    const text = document.body.textContent ?? ''
    // 用标题常量判断「这一屏是不是欢迎页」，不绑定正文里的小标题
    expect(text).toContain(WELCOME_MOBILE_TITLE)
    expect(text).toContain('打开笔记区')

    // 欢迎页是虚拟笔记：不许读盘、不许写盘
    const called = commandsCalled()
    expect(called).not.toContain('read_note')
    expect(called).not.toContain('write_note')
    expect(called).not.toContain('scan_notebook')
  })

  it('有上次笔记区时走恢复流程，不显示欢迎页', async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'load_notebook_root') return 'content://tree/notes'
      if (command === 'is_debug_build') return false
      if (command === 'scan_notebook') {
        return { root: 'content://tree/notes', name: 'notes', entries: [] }
      }
      return null
    })

    await mountApp()

    expect(document.body.textContent ?? '').not.toContain(WELCOME_MOBILE_TITLE)
  })
})
