import { useEffect, useRef, useState, type RefObject } from 'react'
import type { InputRef } from 'antd'
import { Button, Input, message } from 'antd'
import { CloseOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import type { Editor } from '@tiptap/core'
import { findInDocument, selectFindMatch, type FindMatch } from '../editor/find'

export interface PlainFindMatch {
  from: number
  to: number
}

interface FindBarProps {
  editor: Editor
  open: boolean
  onClose: () => void
  mode?: 'markdown' | 'plain'
  plainValue?: string
  plainTextareaRef?: RefObject<HTMLTextAreaElement | null>
  onPlainChange?: (value: string, selectionStart: number, selectionEnd: number) => void
}

function findPlainMatches(value: string, query: string): PlainFindMatch[] {
  const raw = query.trim()
  if (!raw) return []
  const haystack = value.toLowerCase()
  const needle = raw.toLowerCase()
  const matches: PlainFindMatch[] = []
  let index = haystack.indexOf(needle)
  while (index >= 0) {
    matches.push({ from: index, to: index + raw.length })
    index = haystack.indexOf(needle, index + Math.max(1, needle.length))
  }
  return matches
}

export function FindBar({
  editor,
  open,
  onClose,
  mode = 'markdown',
  plainValue = '',
  plainTextareaRef,
  onPlainChange,
}: FindBarProps) {
  const isPlain = mode === 'plain'
  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matches, setMatches] = useState<FindMatch[]>([])
  const [plainMatches, setPlainMatches] = useState<PlainFindMatch[]>([])
  const [index, setIndex] = useState(-1)
  const inputRef = useRef<InputRef>(null)

  const matchCount = isPlain ? plainMatches.length : matches.length

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
      return () => window.clearTimeout(timer)
    }
    editor.commands.clearSearchHighlights()
    setTerm('')
    setReplacement('')
    setMatches([])
    setPlainMatches([])
    setIndex(-1)
    return undefined
  }, [open, editor])

  useEffect(() => {
    if (!open) return
    if (isPlain) {
      setPlainMatches(findPlainMatches(plainValue, term))
      setIndex(-1)
      return
    }
    const next = findInDocument(editor, term)
    setMatches(next)
    setIndex(-1)
    editor.commands.setSearchHighlights(next, -1)
  }, [editor, isPlain, open, plainValue, term])

  const move = (delta: number) => {
    if (matchCount === 0) return
    const next =
      index < 0 && delta > 0
        ? 0
        : (index + delta + matchCount) % matchCount
    setIndex(next)
    if (isPlain) {
      const match = plainMatches[next]
      const textarea = plainTextareaRef?.current
      if (match && textarea) {
        const line = plainValue.slice(0, match.from).split('\n').length
        const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 22
        textarea.scrollTop = Math.max(0, (line - 3) * lineHeight)
        textarea.focus({ preventScroll: true })
        textarea.setSelectionRange(match.from, match.to)
        // App 的 onSelect 会同步选中状态并触发一次 React 重渲染。
        // 再补一帧，避免受控 textarea 重渲染后选中范围被浏览器重置。
        window.requestAnimationFrame(() => {
          if (document.activeElement !== textarea) return
          textarea.setSelectionRange(match.from, match.to)
        })
      }
      // 关键：TXT 查找后不要把焦点还给查找输入框，否则 textarea 失焦，
      // 浏览器会把选区显示成“看不见”的状态。保持 textarea 聚焦才能稳定看到光标。
      return
    }
    editor.commands.setSearchHighlights(matches, next)
    selectFindMatch(editor, matches[next])
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }

  const replaceMarkdown = (all: boolean) => {
    if (!term.trim() || matchCount === 0) return
    if (isPlain) return
    const textMatches = matches.filter((match) => match.kind === 'text')
    if (textMatches.length === 0) {
      message.info('当前匹配在公式内部，暂不支持替换')
      return
    }
    if (all) {
      const transaction = editor.state.tr
      for (const match of textMatches.slice().reverse()) {
        if (replacement) transaction.insertText(replacement, match.from, match.to)
        else transaction.delete(match.from, match.to)
      }
      editor.view.dispatch(transaction)
    } else {
      const current = index >= 0 ? matches[index] : undefined
      if (current?.kind === 'math') {
        message.info('当前匹配在公式内部，暂不支持替换')
        return
      }
      const target = current?.kind === 'text' ? current : textMatches[0]
      if (!target) return
      const transaction = editor.state.tr
      if (replacement) transaction.insertText(replacement, target.from, target.to)
      else transaction.delete(target.from, target.to)
      editor.view.dispatch(transaction)
    }
    const next = findInDocument(editor, term)
    setMatches(next)
    setIndex(-1)
    editor.commands.setSearchHighlights(next, -1)
  }

  const replacePlain = (all: boolean) => {
    if (!term.trim() || plainMatches.length === 0 || !onPlainChange) return
    if (all) {
      let result = ''
      let cursor = 0
      for (const match of plainMatches) {
        result += plainValue.slice(cursor, match.from) + replacement
        cursor = match.to
      }
      result += plainValue.slice(cursor)
      onPlainChange(result, result.length, result.length)
      return
    }
    const target =
      plainMatches[index >= 0 ? index : 0] ?? plainMatches[0]
    if (!target) return
    const next =
      plainValue.slice(0, target.from) +
      replacement +
      plainValue.slice(target.to)
    const caret = target.from + replacement.length
    onPlainChange(next, caret, caret)
  }

  const replace = () => {
    if (isPlain) replacePlain(false)
    else replaceMarkdown(false)
  }

  const replaceAll = () => {
    if (isPlain) replacePlain(true)
    else replaceMarkdown(true)
  }

  const close = () => {
    editor.commands.clearSearchHighlights()
    setTerm('')
    setReplacement('')
    setMatches([])
    setPlainMatches([])
    setIndex(-1)
    onClose()
  }

  if (!open) return null

  return (
    <div className="find-bar">
      <Input
        ref={inputRef}
        size="small"
        allowClear
        value={term}
        placeholder={
          isPlain
            ? '在文件中查找（纯文本）'
            : '在文件中查找（正文，含公式内部 LaTeX）'
        }
        className="find-input"
        onChange={(event) => setTerm(event.target.value)}
        onPressEnter={() => move(1)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close()
        }}
      />
      <span className="find-count">
        {matchCount > 0 && index >= 0 ? `${index + 1}/${matchCount}` : `0/${matchCount}`}
      </span>
      <Button
        size="small"
        type="text"
        icon={<UpOutlined />}
        title="上一个"
        onClick={() => move(-1)}
      />
      <Button
        size="small"
        type="text"
        icon={<DownOutlined />}
        title="下一个"
        onClick={() => move(1)}
      />
      <Input
        size="small"
        allowClear
        value={replacement}
        placeholder="替换为"
        className="find-replace-input"
        onChange={(event) => setReplacement(event.target.value)}
        onPressEnter={replace}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close()
        }}
      />
      <Button size="small" onClick={replace} disabled={matchCount === 0}>
        替换
      </Button>
      <Button size="small" onClick={replaceAll} disabled={matchCount === 0}>
        全部替换
      </Button>
      <Button
        size="small"
        type="text"
        icon={<CloseOutlined />}
        title="关闭查找"
        onClick={close}
      />
    </div>
  )
}
