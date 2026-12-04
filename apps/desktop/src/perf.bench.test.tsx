import { describe, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { Editor } from '@tiptap/core'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createExtensions } from './editor/extensions'
import { readEditorState } from './editor/editorState'
import { codeLowlight } from './editor/codeBlock'
import { Outline } from './shell/Outline'
import type { HeadingInfo } from './editor/editorState'

// 默认用这台机器上的大笔记（46KB、50 个代码块）。换文件用 MNOTE_PERF_NOTE 覆盖。
const NOTE =
  process.env.MNOTE_PERF_NOTE ??
  'F:/下载/notes_test/经验和学习笔记/Linux/Linux经验(2018.8.29).md'
// npm test 默认不跑，避免依赖本机文件；MNOTE_PERF=1 时才执行。
const ENABLED = process.env.MNOTE_PERF === '1' && existsSync(NOTE)

function makeEditor(markdown: string, dropCodeHighlight = false) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const extensions = createExtensions().filter(
    (extension) => !dropCodeHighlight || extension.name !== 'mdynoteCodeHighlight',
  )
  return new Editor({
    element,
    extensions,
    content: markdown,
    contentType: 'markdown',
  } as never)
}

function log(message: string) {
  // eslint-disable-next-line no-console
  console.log(message)
}

function bench(label: string, runs: number, fn: () => void) {
  for (let index = 0; index < 2; index += 1) fn()
  const start = performance.now()
  for (let index = 0; index < runs; index += 1) fn()
  const perRun = (performance.now() - start) / runs
  log(`${label}: ${perRun.toFixed(2)} ms/次 (${runs} 次)`)
  return perRun
}

/** 模拟真实按键：ProseMirror 的 insertText 事务（不是 insertContentAt 命令）。 */
function typeAt(editor: Editor, position: number) {
  const start = performance.now()
  editor.view.dispatch(editor.state.tr.insertText('x', position))
  const insert = performance.now() - start
  const stateStart = performance.now()
  readEditorState(editor)
  const state = performance.now() - stateStart
  return { insert, state }
}

function benchTyping(label: string, editor: Editor, position: () => number, runs: number) {
  let insert = 0
  let state = 0
  for (let index = 0; index < runs; index += 1) {
    const result = typeAt(editor, position())
    insert += result.insert
    state += result.state
  }
  log(
    `${label}: 插入 ${(insert / runs).toFixed(2)} ms | readEditorState ${(state / runs).toFixed(2)} ms | 合计 ${((insert + state) / runs).toFixed(2)} ms`,
  )
}

describe.skipIf(!ENABLED)('perf（MNOTE_PERF=1 时运行）', () => {
  it('大笔记输入成本', async () => {
    const markdown = readFileSync(NOTE, 'utf8')
    const parseStart = performance.now()
    const editor = makeEditor(markdown)
    log(`note: ${markdown.length} chars, parse ${(performance.now() - parseStart).toFixed(0)} ms`)

    let codeBlocks = 0
    let smallestBlock = -1
    let smallestSize = Number.POSITIVE_INFINITY
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') {
        codeBlocks += 1
        if (node.textContent.length < smallestSize) {
          smallestSize = node.textContent.length
          smallestBlock = pos
        }
        return false
      }
      return true
    })
    log(`code blocks: ${codeBlocks}（最小 ${smallestSize} 字符）`)

    bench('getMarkdown() 单次', 10, () => {
      editor.getMarkdown()
    })
    bench('doc.descendants 标题扫描', 10, () => {
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'heading') return
      })
    })
    bench('lowlight 高亮全部代码块（仅词法）', 5, () => {
      editor.state.doc.descendants((node) => {
        if (node.type.name !== 'codeBlock') return
        const language =
          typeof node.attrs.language === 'string' ? node.attrs.language : ''
        try {
          if (language) codeLowlight.highlight(language, node.textContent)
          else codeLowlight.highlightAuto(node.textContent)
        } catch {
          // 未注册的语言忽略
        }
        return false
      })
    })

    benchTyping(
      '大笔记 · 文末输入',
      editor,
      () => editor.state.doc.content.size - 1,
      8,
    )
    if (smallestBlock >= 0) {
      benchTyping('大笔记 · 代码块内输入', editor, () => smallestBlock + 3, 8)
    }

    const small = makeEditor('# 标题\n\n一二三四五\n')
    benchTyping('小笔记 · 文末输入', small, () => small.state.doc.content.size - 1, 8)
    small.destroy()

    // 大纲重渲染：模拟每次按键 pos 全部平移
    const headings: HeadingInfo[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        headings.push({
          level: Number(node.attrs.level) || 1,
          text: node.textContent || '(空标题)',
          pos,
        })
      }
    })
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const renderOutline = (shift: number) =>
      root.render(
        <Outline
          editor={editor as never}
          headings={headings.map((heading) => ({ ...heading, pos: heading.pos + shift }))}
          activePos={headings[0]?.pos ?? null}
          activeColor="#2f6fed"
          width={240}
          visible
          onToggle={() => {}}
          notePath="x.md"
          collapsedKeys={[]}
          defaultCollapsed={false}
          onCollapsedChange={() => {}}
        />,
      )
    await act(async () => {
      renderOutline(0)
    })
    let start = performance.now()
    for (let index = 0; index < 20; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        renderOutline(index + 1)
      })
    }
    log(
      `大纲重渲染（${headings.length} 个标题，pos 每次平移）：${((performance.now() - start) / 20).toFixed(2)} ms/次`,
    )
    start = performance.now()
    for (let index = 0; index < 20; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        renderOutline(20)
      })
    }
    log(`大纲重渲染（pos 不变）：${((performance.now() - start) / 20).toFixed(2)} ms/次`)
    root.unmount()
    host.remove()

    editor.destroy()
  })
  it('切换标签：Markdown 重新解析 vs JSON 缓存恢复', () => {
    const markdown = readFileSync(NOTE, 'utf8')
    const editor = makeEditor(markdown)
    const md = editor.getMarkdown()
    const json = editor.getJSON()
    log(`笔记大小：${markdown.length} 字符，文档 ${editor.state.doc.content.size} 个位置`)
    bench('setContent(markdown) 切换加载', 2, () => {
      editor.commands.setContent(md, { contentType: 'markdown' } as never)
    })
    bench('setContent(json) 切换加载（缓存）', 6, () => {
      editor.commands.setContent(json)
    })
    bench('editor.getJSON() 切走时存缓存', 10, () => {
      editor.getJSON()
    })
    editor.destroy()
  }, 30000)

})
