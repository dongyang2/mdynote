/**
 * 移动端「笔记内查找」（标题栏下面那条）。
 *
 * 和桌面端 shell/FindBar 的查找逻辑完全一致，差别只在 UI：桌面用 antd 的
 * Input/Button（WebView 77 上样式整片失效），这里用原生控件；手机端没有
 * 普通 textarea 模式（.txt 也走 TipTap），所以只有 markdown 这一路。
 *
 * 复用的都是现成的：
 * - findInDocument：正文文字 + 公式 LaTeX（不匹配 ** / # 这类标记）
 * - pickFindMatchIndex：从当前光标/选区找下一个/上一个，到头绕回
 * - selectFindMatch：设选区 + 把「匹配本身」滚到视口 35%（长段落不滚过头）
 * - SearchHighlight 扩展的 setSearchHighlights / clearSearchHighlights + .search-hit 样式
 *
 * 输入时只高亮全部匹配、不自动跳（Enter / 下一个才跳）；跳完**把输入框 blur 掉**、
 * 收起键盘，让匹配区域能多看几行（想继续输入再点搜索框）；当前匹配靠 .search-hit-current 标出。
 * 始终不进编辑态（编辑区不 focus），查找/跳转都是浏览态行为。
 */
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { CloseOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import {
  findInDocument,
  pickFindMatchIndex,
  selectFindMatch,
  type FindMatch,
} from '../editor/find'

interface Props {
  editor: Editor
  onClose: () => void
  /** 替换遇到公式内匹配时的提示（MobileApp 接到 showInfo）。 */
  onNotice: (text: string) => void
}

const S = {
  wrap: { display: 'flex', flexDirection: 'column' as const, marginTop: 8 },
  row: { display: 'flex', alignItems: 'center' } as const,
  row2: { display: 'flex', alignItems: 'center', marginTop: 6 } as const,
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 34,
    padding: '4px 8px',
    borderRadius: 8,
    border: '1px solid #d5ccba',
    fontSize: 13,
    color: '#2b2721',
    background: '#fff',
    boxSizing: 'border-box' as const,
  } as const,
  count: {
    flex: 'none',
    marginLeft: 6,
    minWidth: 34,
    textAlign: 'center' as const,
    fontSize: 12,
    color: '#6b6459',
  } as const,
  iconBtn: {
    flex: 'none',
    marginLeft: 4,
    minWidth: 32,
    minHeight: 32,
    padding: '2px 6px',
    borderRadius: 8,
    border: '1px solid #c9c0ae',
    background: '#fff',
    color: '#3f3a33',
    fontSize: 14,
    lineHeight: 1,
  } as const,
  textBtn: {
    flex: 'none',
    marginLeft: 6,
    minHeight: 32,
    padding: '4px 10px',
    borderRadius: 8,
    border: '1px solid #b08a5a',
    background: '#b08a5a',
    color: '#fff',
    fontSize: 12,
    fontWeight: 600,
  } as const,
} as const

export default function MobileFindBar({ editor, onClose, onNotice }: Props) {
  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matches, setMatches] = useState<FindMatch[]>([])
  const [index, setIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // 打开就聚焦搜索框（手机上程序化聚焦不一定弹输入法，用户点一下也行）
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [])

  // 卸载（关查找 / 换笔记）时清掉高亮
  useEffect(() => {
    return () => {
      if (!editor.isDestroyed) editor.commands.clearSearchHighlights()
    }
  }, [editor])

  // 输入即时高亮全部匹配；不自动跳到第一处（和桌面 FindBar 一致）
  useEffect(() => {
    const next = findInDocument(editor, term)
    setMatches(next)
    setIndex(-1)
    if (!editor.isDestroyed) editor.commands.setSearchHighlights(next, -1)
  }, [editor, term])

  const move = (delta: 1 | -1) => {
    if (matches.length === 0) return
    // 每次从当前光标/选区出发：向下用选区终点，向上用起点（和桌面一致）
    const anchor = delta > 0 ? editor.state.selection.to : editor.state.selection.from
    const next = pickFindMatchIndex(matches, anchor, delta)
    if (next < 0) return
    setIndex(next)
    editor.commands.setSearchHighlights(matches, next)
    selectFindMatch(editor, matches[next])
    // 把键盘收掉：跳完要让匹配那块内容占满屏幕（想继续输入再点搜索框）。
    // 不 focus 编辑器（浏览态，不弹输入法）。
    inputRef.current?.blur()
  }

  const refreshAfterReplace = () => {
    const next = findInDocument(editor, term)
    setMatches(next)
    setIndex(-1)
    if (!editor.isDestroyed) editor.commands.setSearchHighlights(next, -1)
  }

  const replaceOne = () => {
    if (!term.trim() || matches.length === 0) return
    const anchor = editor.state.selection.to
    const target = matches[pickFindMatchIndex(matches, anchor, 1)]
    if (!target) return
    if (target.kind === 'math') {
      onNotice('当前匹配在公式内部，暂不支持替换')
      return
    }
    const transaction = editor.state.tr
    if (replacement) transaction.insertText(replacement, target.from, target.to)
    else transaction.delete(target.from, target.to)
    editor.view.dispatch(transaction)
    refreshAfterReplace()
    // 光标移到替换后的文本末尾，下一次查找/替换从这里继续
    const caret = Math.min(target.from + replacement.length, editor.state.doc.content.size)
    editor.chain().setTextSelection(caret).scrollIntoView().run()
  }

  const replaceAll = () => {
    if (!term.trim() || matches.length === 0) return
    const textMatches = matches.filter((match) => match.kind === 'text')
    if (textMatches.length === 0) {
      onNotice('当前匹配在公式内部，暂不支持替换')
      return
    }
    const transaction = editor.state.tr
    for (const match of textMatches.slice().reverse()) {
      if (replacement) transaction.insertText(replacement, match.from, match.to)
      else transaction.delete(match.from, match.to)
    }
    editor.view.dispatch(transaction)
    refreshAfterReplace()
  }

  const close = () => {
    if (!editor.isDestroyed) editor.commands.clearSearchHighlights()
    onClose()
  }

  const count = matches.length
  const countText = count > 0 && index >= 0 ? `${index + 1}/${count}` : `0/${count}`

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'Escape') {
      close()
    }
  }

  return (
    <div style={S.wrap} className="mobile-find-bar">
      <div style={S.row}>
        <input
          ref={inputRef}
          className="find-input"
          style={S.input}
          value={term}
          placeholder="在本文中查找（正文，含公式内部 LaTeX）"
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={onSearchKey}
        />
        <span style={S.count} aria-label="匹配计数">
          {countText}
        </span>
        <button
          type="button"
          style={S.iconBtn}
          aria-label="上一个"
          disabled={count === 0}
          onClick={() => move(-1)}
        >
          <UpOutlined />
        </button>
        <button
          type="button"
          style={S.iconBtn}
          aria-label="下一个"
          disabled={count === 0}
          onClick={() => move(1)}
        >
          <DownOutlined />
        </button>
        <button type="button" style={S.iconBtn} aria-label="关闭查找" onClick={close}>
          <CloseOutlined />
        </button>
      </div>
      <div style={S.row2}>
        <input
          className="find-replace-input"
          style={S.input}
          value={replacement}
          placeholder="替换为"
          onChange={(event) => setReplacement(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              replaceOne()
            } else if (event.key === 'Escape') {
              close()
            }
          }}
        />
        <button
          type="button"
          style={S.textBtn}
          disabled={count === 0}
          onClick={replaceOne}
        >
          替换
        </button>
        <button
          type="button"
          style={S.textBtn}
          disabled={count === 0}
          onClick={replaceAll}
        >
          全部替换
        </button>
      </div>
    </div>
  )
}
