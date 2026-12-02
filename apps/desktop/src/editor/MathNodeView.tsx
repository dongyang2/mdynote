import { useEffect, useRef, useState, type RefObject } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import katex from 'katex'

function MathNodeView({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const isBlock = node.type.name === 'blockMath'
  const [editing, setEditing] = useState(!node.attrs.latex)
  const [draft, setDraft] = useState(String(node.attrs.latex ?? ''))
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!editing) return
    const timer = window.setTimeout(() => {
      const element = inputRef.current
      if (!element) return
      element.focus()
      element.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [editing])

  const commit = () => {
    const latex = draft.trim()
    if (!latex) {
      deleteNode()
      return
    }
    updateAttributes({ latex })
    setEditing(false)
  }

  // 新建的空公式在输入框失焦时不要立刻删掉，否则按钮点下去看起来“没反应”。
  const commitOnBlur = () => {
    if (!draft.trim()) return
    commit()
  }

  const cancel = () => {
    if (!node.attrs.latex) {
      deleteNode()
      return
    }
    setDraft(String(node.attrs.latex))
    setEditing(false)
  }

  const startEditing = () => {
    setDraft(String(node.attrs.latex ?? ''))
    setEditing(true)
  }

  const commonProps = {
    className: `${isBlock ? 'math-node math-block' : 'math-node math-inline'}${editing ? ' math-editing' : ''}`,
    as: (isBlock ? 'div' : 'span') as 'div' | 'span',
    contentEditable: false as const,
    onMouseDown: (event: React.MouseEvent) => event.stopPropagation(),
  }

  if (editing) {
    if (isBlock) {
      return (
        <NodeViewWrapper {...commonProps}>
          <div
            className="math-live-preview"
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(draft || '\\;', {
                throwOnError: false,
                displayMode: true,
              }),
            }}
          />
          <textarea
            ref={inputRef as RefObject<HTMLTextAreaElement>}
            className="math-block-editor"
            rows={3}
            value={draft}
            spellCheck={false}
            placeholder="输入 LaTeX，例如 \\displaystyle a = \\sum_{i\\in T} i"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitOnBlur}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                commit()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                cancel()
              }
            }}
          />
        </NodeViewWrapper>
      )
    }

    return (
      <NodeViewWrapper {...commonProps}>
        <span
          className="math-live-preview math-live-preview-inline"
          dangerouslySetInnerHTML={{
            __html: katex.renderToString(draft || '\\;', {
              throwOnError: false,
              displayMode: false,
            }),
          }}
        />
        <input
          ref={inputRef as RefObject<HTMLInputElement>}
          className="math-inline-editor"
          value={draft}
          spellCheck={false}
          placeholder="输入 LaTeX，例如 \\forall i \\in I"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commitOnBlur}
          onMouseDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Tab') {
              event.preventDefault()
              commit()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              cancel()
            }
          }}
        />
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper {...commonProps}>
      <span
        className="math-render"
        role="button"
        tabIndex={0}
        title="点击编辑公式"
        onClick={startEditing}
        onKeyDown={(event) => {
          if (event.key === 'Enter') startEditing()
        }}
        dangerouslySetInnerHTML={{
          __html: katex.renderToString(String(node.attrs.latex ?? ''), {
            throwOnError: false,
            displayMode: isBlock,
          }),
        }}
      />
    </NodeViewWrapper>
  )
}

export function InlineMathNodeView(props: NodeViewProps) {
  return <MathNodeView {...props} />
}

export function BlockMathNodeView(props: NodeViewProps) {
  return <MathNodeView {...props} />
}
