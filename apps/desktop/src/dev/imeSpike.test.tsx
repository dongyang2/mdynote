import { describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import ImeSpike from './imeSpike'
import { ImeProbe } from './imeProbe'
import { createExtensions } from '../editor/extensions'

/** jsdom 没有 CompositionEvent，手搓一个带 data 的事件喂给探针 */
function fireComposition(target: HTMLElement, type: string, data: string): void {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'data', { value: data, configurable: true })
  target.dispatchEvent(ev)
}

function makeEditor(): { editor: Editor; host: HTMLElement } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const editor = new Editor({
    element: host,
    extensions: createExtensions({}),
    content: '<p>abc</p>',
  })
  return { editor, host }
}

function tick(ms = 120): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('ImeSpike 页面', () => {
  it('能挂载，并渲染出用例与导出入口', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true

    const root = createRoot(container)
    await act(async () => {
      root.render(<ImeSpike />)
    })

    expect(container.textContent).toContain('输入法自检')
    expect(container.textContent).toContain('导出结果')
    expect(container.textContent).toContain('纯中文组字')
    expect(container.textContent).toContain('加粗边界')
    // 编辑器用的是真实扩展集
    expect(container.querySelector('.mdynote-prosemirror')).not.toBeNull()
    // 预设笔记确实被 Markdown 解析进了编辑器，不是空文档
    expect(container.textContent).toContain('加粗结尾')
    expect(container.textContent).toContain('单元格')

    await act(async () => {
      root.unmount()
    })
    document.body.innerHTML = ''
  })
})

describe('ImeProbe 集成（真 Editor + 模拟 IME）', () => {
  it('正常提交不产生任何判定', async () => {
    const { editor, host } = makeEditor()
    const probe = new ImeProbe()
    probe.attach(editor)

    editor.commands.focus('end')
    fireComposition(editor.view.dom, 'compositionstart', '')
    editor.commands.insertContent('好')
    fireComposition(editor.view.dom, 'compositionend', '好')
    await tick()

    expect(probe.findings).toHaveLength(0)
    expect(probe.lastResult?.code).toBe('OK')

    probe.detach()
    editor.destroy()
    host.remove()
  })

  it('文档里多出字符时判 DUP', async () => {
    const { editor, host } = makeEditor()
    const probe = new ImeProbe()
    probe.attach(editor)

    editor.commands.focus('end')
    fireComposition(editor.view.dom, 'compositionstart', '')
    // 模拟已知缺陷：提交一个「好」，文档里却变成两个
    editor.commands.insertContent('好好')
    fireComposition(editor.view.dom, 'compositionend', '好')
    await tick()

    expect(probe.findings.some((f) => f.code === 'DUP')).toBe(true)
    expect(probe.failCount()).toBeGreaterThan(0)

    probe.detach()
    editor.destroy()
    host.remove()
  })

  it('快速连打不会被后一个键抢占（回归：曾误报 DUP）', async () => {
    const { editor, host } = makeEditor()
    const probe = new ImeProbe()
    probe.attach(editor)

    editor.commands.focus('end')
    // 模拟真实键盘：beforeinput 声明提交了 '1'，紧接着 '5' 也到了。
    // 曾经用定时器判定，结果把两次插入合成 '15'，误判成重复字符。
    const ev = new Event('beforeinput', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'inputType', { value: 'insertText' })
    Object.defineProperty(ev, 'data', { value: '1' })
    editor.view.dom.dispatchEvent(ev)

    editor.commands.insertContent('1')
    editor.commands.insertContent('5')
    await tick()

    expect(probe.findings.filter((f) => f.code === 'DUP')).toHaveLength(0)

    probe.detach()
    editor.destroy()
    host.remove()
  })

  it('忽略空提交（IME 重排候选），不误报 MISMATCH', async () => {
    const { editor, host } = makeEditor()
    const probe = new ImeProbe()
    probe.attach(editor)

    editor.commands.focus('end')
    fireComposition(editor.view.dom, 'compositionstart', '')
    // 拼音过程中的 preedit 被写进文档
    editor.commands.insertContent('这')
    // 输入法重排候选，发一个空 compositionend
    fireComposition(editor.view.dom, 'compositionend', '')
    await tick()

    expect(probe.findings).toHaveLength(0)

    // 真正的提交随后到达：IME 会用最终文本“替换”掉 preedit，而不是追加
    const pos = editor.state.selection.from
    editor.commands.deleteRange({ from: pos - 1, to: pos })
    editor.commands.insertContent('这哦')
    fireComposition(editor.view.dom, 'compositionend', '这哦')
    await tick()

    expect(probe.findings).toHaveLength(0)
    expect(probe.lastResult?.code).toBe('OK')

    probe.detach()
    editor.destroy()
    host.remove()
  })

  it('提交内容没进文档时判 LOST', async () => {
    const { editor, host } = makeEditor()
    const probe = new ImeProbe()
    probe.attach(editor)

    editor.commands.focus('end')
    fireComposition(editor.view.dom, 'compositionstart', '')
    // 模拟吞字：什么都没插进去。
    // 探针用事务驱动判定；真吞字时不会发生事务，靠 300ms 兜底定时器收尾
    fireComposition(editor.view.dom, 'compositionend', '你好')
    await tick(500)

    expect(probe.findings.some((f) => f.code === 'LOST')).toBe(true)

    probe.detach()
    editor.destroy()
    host.remove()
  })
})
