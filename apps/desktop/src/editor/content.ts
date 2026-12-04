import type { Editor } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'

/**
 * 清空撤销栈。
 *
 * 切换笔记用的是 `setContent()`，它会作为普通事务被记进 undo 历史，
 * 于是 Ctrl+Z 会一路退回上一篇笔记、甚至初始的欢迎文档。
 * 重建 EditorState 会重新初始化所有插件状态（包括 history），文档和选区保持不变。
 */
export function resetEditorHistory(editor: Editor): void {
  const { state } = editor.view
  const next = EditorState.create({
    doc: state.doc,
    selection: state.selection,
    plugins: state.plugins,
  })
  editor.view.updateState(next)
}

/**
 * 去掉 marked 在解析 Markdown 时自动生成的裸链接标记。
 *
 * 理由：
 *  1. GFM 自动链接会把中文一起吞进去：`（https://x/Eva）。行文` 的 href 会包含 `）。行文`；
 *  2. 即使是干净的裸链接，保存时也会被改写成 `[https://x](https://x)`，污染正文。
 *
 * 判断依据：链接文字以 http(s):// 开头，且与 href（URL 解码后）完全一致 → 属于自动链接，
 * 去掉标记保留纯文本，由 UrlLinks 装饰负责下划线、由 Ctrl+点击负责打开。
 */
export function stripAutoLinkMarks(editor: Editor): void {
  const linkType = editor.schema.marks.link
  if (!linkType) return
  const ranges: Array<[number, number]> = []
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    const link = node.marks.find((mark) => mark.type === linkType)
    if (!link) return
    const text = node.text ?? ''
    if (!/^https?:\/\//i.test(text)) return
    const href = String(link.attrs.href ?? '')
    let decoded = href
    try {
      decoded = decodeURI(href)
    } catch {
      decoded = href
    }
    if (decoded === text) ranges.push([pos, pos + text.length])
  })
  if (ranges.length === 0) return
  const transaction = editor.state.tr
  for (const [from, to] of ranges) transaction.removeMark(from, to, linkType)
  transaction.setMeta('addToHistory', false)
  editor.view.dispatch(transaction)
}

/** 把 Markdown 装进编辑器：修正自动链接并清空撤销栈。 */
/**
 * 从缓存的 ProseMirror JSON 恢复内容（切回已打开过的标签用）。
 *
 * 同一篇大笔记：markdown 重新解析约 300ms，JSON 恢复约 5ms；
 * 缓存来自 editor.getJSON()，保存格式仍是 Markdown，不受影响。
 */
export function loadEditorJson(editor: Editor, json: unknown): void {
  // 缓存里的文档已经做过 stripAutoLinkMarks，不用再全量扫一遍
  editor.commands.setContent(json as never, { emitUpdate: false } as never)
  resetEditorHistory(editor)
}

export function loadMarkdownContent(editor: Editor, markdown: string): void {
  editor.commands.setContent(markdown, { contentType: 'markdown' } as never)
  stripAutoLinkMarks(editor)
  resetEditorHistory(editor)
}

/** 清空编辑器（切到 TXT、关闭全部标签时）：同样不留下跨文档的撤销历史。 */
export function clearEditorContent(editor: Editor): void {
  editor.commands.setContent('')
  resetEditorHistory(editor)
}
