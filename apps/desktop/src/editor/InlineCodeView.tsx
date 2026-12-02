import { useEffect, useRef, useState } from 'react'
import { NodeViewProps, NodeViewWrapper } from '@tiptap/react'

/**
 * 行内代码的就地编辑视图。
 * 平时显示成代码块样式的小框；点一下变成输入框，回车/失焦提交，Esc 取消。
 * 空框（刚从工具栏创建）直接进入编辑态，并显示「代码」占位。
 */
export function InlineCodeView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const value = String(node.attrs.text ?? '')
  const [editing, setEditing] = useState(value === '')
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [editing])

  useEffect(() => {
    if (editing) return
    setDraft(value)
  }, [value, editing])

  const commit = () => {
    const text = draft
    if (!text) {
      deleteNode()
      return
    }
    updateAttributes({ text })
    setEditing(false)
  }

  const cancel = () => {
    if (!value) {
      deleteNode()
      return
    }
    setDraft(value)
    setEditing(false)
  }

  const startEditing = () => {
    setDraft(value)
    setEditing(true)
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`inline-code-node${selected ? ' inline-code-selected' : ''}`}
    >
      {editing ? (
        <input
          ref={inputRef}
          className="inline-code-input"
          value={draft}
          spellCheck={false}
          placeholder="代码"
          size={Math.max(4, draft.length + 1)}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              cancel()
            }
          }}
        />
      ) : (
        <code
          className="inline-code"
          onMouseDown={(event) => {
            event.stopPropagation()
            startEditing()
          }}
        >
          {value}
        </code>
      )}
    </NodeViewWrapper>
  )
}
