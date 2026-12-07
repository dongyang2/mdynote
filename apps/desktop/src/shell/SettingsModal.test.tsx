import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SettingsModal } from './SettingsModal'
import { DEFAULT_SETTINGS } from '../core/settings'
import tauriConfig from '../../src-tauri/tauri.conf.json'

let root: Root | null = null
let container: HTMLDivElement | null = null

async function renderModal(initialTab: string) {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(
      <SettingsModal
        open
        settings={DEFAULT_SETTINGS}
        onChange={() => {}}
        onClose={() => {}}
        initialTab={initialTab}
      />,
    )
  })
}

function tabLabels(): string[] {
  return Array.from(document.querySelectorAll('[role="tab"]')).map(
    (node) => node.textContent?.trim() ?? '',
  )
}

async function clickTab(label: string) {
  const tab = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).find(
    (node) => node.textContent?.trim() === label,
  )
  expect(tab).toBeTruthy()
  await act(async () => {
    tab!.click()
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

describe('设置 · 默认颜色', () => {
  it('子菜单叫「多级标题」，用应用内调色板而不是系统取色器', async () => {
    await renderModal('colors')

    expect(tabLabels()).toContain('多级标题')
    expect(tabLabels()).not.toContain('标题 1–6')

    await clickTab('多级标题')

    // 6 个标题色块都是应用内调色板触发器
    expect(document.querySelectorAll('.heading-color-trigger')).toHaveLength(6)
    // 不再有系统 color input（它会弹出带取色器的系统调色盘）
    expect(document.querySelectorAll('input[type="color"]')).toHaveLength(0)

    // 点色块应打开应用内调色板面板
    const trigger = document.querySelector<HTMLButtonElement>('.heading-color-trigger')
    expect(trigger).not.toBeNull()
    await act(async () => {
      trigger!.click()
    })
    expect(document.querySelector('.ant-color-picker-inner')).not.toBeNull()
  })
})

function firePointer(
  target: EventTarget,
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

describe('设置 · 界面透明度', () => {
  it('提供窗口透明度设置和恢复不透明按钮', async () => {
    await renderModal('ui')
    expect(document.body.textContent).toContain('窗口透明度')
    expect(document.body.textContent).toContain('透明度')
    expect(document.body.textContent).toContain('恢复不透明')
  })
})

describe('设置 · 关于', () => {
  it('显示版本号，点击「框架版本」才展开具体版本', async () => {
    await renderModal('about')

    expect(tabLabels()).toContain('关于')
    expect(document.body.textContent).toContain('mdynote')
    // 版本号必须跟 tauri.conf.json 一致：曾经这里手抄过常量，升版本时会漂移。
    expect(document.body.textContent).toContain(`版本 ${tauriConfig.version}`)
    expect(document.body.textContent).toContain('框架版本')
    expect(document.querySelector('.about-frameworks')).toBeNull()

    const toggle = document.querySelector<HTMLButtonElement>(
      '.about-frameworks-toggle',
    )
    expect(toggle).not.toBeNull()
    expect(toggle!.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      toggle!.click()
    })

    expect(document.querySelector('.about-frameworks')).not.toBeNull()
    expect(toggle!.getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).toContain('Tauri')
    expect(document.body.textContent).toContain('2.12.7')
    expect(document.body.textContent).toContain('React')
    expect(document.body.textContent).toContain('19.3.1')
    expect(document.body.textContent).toContain('TipTap')
  })
})

describe('设置 · 窗口拖动', () => {
  it('拖动标题栏可移动设置窗口', async () => {
    await renderModal('ui')
    const modal = document.querySelector<HTMLElement>(
      '.settings-modal-root .ant-modal',
    )
    const header = document.querySelector<HTMLElement>(
      '.settings-modal-root .ant-modal-header',
    )
    expect(modal).not.toBeNull()
    expect(header).not.toBeNull()

    // jsdom 不做布局，手动给窗口和标题栏尺寸，便于验证拖动量与边界。
    const rect = (
      left: number,
      top: number,
      width: number,
      height: number,
    ): DOMRect => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    })
    modal!.getBoundingClientRect = () => rect(300, 100, 660, 600)
    header!.getBoundingClientRect = () => rect(300, 100, 660, 56)

    await act(async () => {
      firePointer(header!, 'pointerdown', 100, 100)
      firePointer(window, 'pointermove', 160, 145)
    })
    expect(modal!.style.transform).toBe('translate(60px, 45px)')
    expect(document.body.classList.contains('settings-modal-dragging')).toBe(true)

    await act(async () => {
      firePointer(window, 'pointerup', 160, 145)
    })
    expect(document.body.classList.contains('settings-modal-dragging')).toBe(false)
  })

  it('关闭按钮不会触发整窗拖动', async () => {
    await renderModal('ui')
    const modal = document.querySelector<HTMLElement>(
      '.settings-modal-root .ant-modal',
    )
    const close = document.querySelector<HTMLElement>(
      '.settings-modal-root .ant-modal-close',
    )
    expect(modal).not.toBeNull()
    expect(close).not.toBeNull()

    await act(async () => {
      firePointer(close!, 'pointerdown', 10, 10)
      firePointer(window, 'pointermove', 120, 120)
    })
    expect(modal!.style.transform).toBe('')
    expect(document.body.classList.contains('settings-modal-dragging')).toBe(false)
  })
})

describe('设置 · 文件系统', () => {
  it('文件显示和文件夹 ID 都在文件系统页，并说明关闭后果', async () => {
    await renderModal('filesystem')
    expect(tabLabels()).toContain('文件系统')
    expect(document.body.textContent).toContain('显示非 Markdown 文件')
    expect(document.body.textContent).toContain('显示 .txt 文件')
    expect(document.body.textContent).toContain('使用文件夹稳定 ID')
    expect(document.body.textContent).toContain('.mdynote-id')
    expect(document.body.textContent).toContain('创建时间将被刷新')
  })
})
