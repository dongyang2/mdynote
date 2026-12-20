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
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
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

describe('标签页悬停提示', () => {
  it('显示文件全名而不是「拖动排序」', async () => {
    await mountApp()
    const tab = container!.querySelector<HTMLElement>('.tab')
    expect(tab).not.toBeNull()
    expect(tab!.getAttribute('title')).toBe('第一篇：颜色与字号')
    expect(tab!.getAttribute('title')).not.toBe('拖动排序')
  })
})

describe('窗口透明度', () => {
  it('启动时把设置的透明度应用到主界面', async () => {
    localStorage.setItem('mdynote.settings.v1', JSON.stringify({ windowOpacity: 0.8 }))
    await mountApp()
    expect(document.querySelector<HTMLElement>('.app')!.style.opacity).toBe('0.8')
  })
})

describe('关闭所有标签页', () => {
  it('关掉最后一个标签后显示没有纸的空编辑区，点树里的笔记可恢复', async () => {
    await mountApp()
    expect(container!.querySelectorAll('.tab')).toHaveLength(1)
    expect(container!.querySelector('.paper')).not.toBeNull()

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.tab .tab-close')!.click()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    expect(container!.querySelectorAll('.tab')).toHaveLength(0)
    expect(container!.querySelector('.paper')).toBeNull()
    expect(container!.querySelector('.editor-empty')).not.toBeNull()
    expect(container!.textContent).toContain('没有打开的标签')

    // 从文件树重新打开一篇笔记
    await act(async () => {
      container!
        .querySelector<HTMLElement>(
          '.sidebar .tree-title[data-tree-path="随笔/第二篇.md"]',
        )!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 80))
    })

    expect(container!.querySelectorAll('.tab')).toHaveLength(1)
    expect(container!.querySelector('.paper')).not.toBeNull()
    expect(container!.querySelector('.editor-empty')).toBeNull()
  })
})
