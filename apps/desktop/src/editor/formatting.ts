import type { Editor } from '@tiptap/core'
import { colorToTone, toneToColor } from './highlight'
import { normalizeHexColor } from '../core/colors'
import type { StyledTextAttrs } from './styledText'

function selectionHasTextColor(editor: Editor, target: string): boolean {
  const markType = editor.schema.marks.styledText
  if (!markType) return false
  const { from, to, empty, $from } = editor.state.selection
  const matches = (mark: { attrs: { color?: string | null } }) =>
    normalizeHexColor(mark.attrs.color)?.toLowerCase() === target
  if (empty) {
    const marks = editor.state.storedMarks ?? $from.marks()
    return marks.some((mark) => mark.type === markType && matches(mark))
  }
  let hasText = false
  let allMatch = true
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return
    hasText = true
    const mark = node.marks.find((candidate) => candidate.type === markType)
    if (!mark || !matches(mark)) allMatch = false
  })
  return hasText && allMatch
}

/** 只改颜色，保留每段文字自己的字号/旧式标签属性。 */
function setTextColor(editor: Editor, color: string | null): void {
  const markType = editor.schema.marks.styledText
  if (!markType) return
  const { from, to, empty, $from } = editor.state.selection
  if (empty) {
    const current = (editor.state.storedMarks ?? $from.marks()).find(
      (mark) => mark.type === markType,
    )
    const fontSize = current?.attrs.fontSize ?? null
    if (!color && !fontSize) {
      editor.chain().focus().unsetStyledText().run()
      return
    }
    editor
      .chain()
      .focus()
      .setStyledText({
        color,
        fontSize,
        legacyFont: Boolean(current?.attrs.legacyFont),
        legacyEscaped: Boolean(current?.attrs.legacyEscaped),
      } satisfies Partial<StyledTextAttrs>)
      .run()
    return
  }

  const tr = editor.state.tr
  let changed = false
  editor.state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return
    const start = Math.max(from, pos)
    const end = Math.min(to, pos + node.nodeSize)
    if (start >= end) return
    const current = node.marks.find((mark) => mark.type === markType)
    tr.removeMark(start, end, markType)
    changed = true
    if (color || current?.attrs.fontSize) {
      tr.addMark(
        start,
        end,
        markType.create({
          color,
          fontSize: current?.attrs.fontSize ?? null,
          legacyFont: Boolean(current?.attrs.legacyFont),
          legacyEscaped: Boolean(current?.attrs.legacyEscaped),
        }),
      )
    }
  })
  if (!changed) return
  editor.view.focus()
  editor.view.dispatch(tr)
}

export function applyTextColor(editor: Editor, color: string): void {
  setTextColor(editor, normalizeHexColor(color) ?? color)
}

/** 字色开关：选区整段已经是这个颜色就取消字色，否则设置为这个颜色。 */
export function toggleTextColor(editor: Editor, color: string): void {
  const target = (normalizeHexColor(color) ?? color).toLowerCase()
  if (selectionHasTextColor(editor, target)) {
    setTextColor(editor, null)
    return
  }
  applyTextColor(editor, color)
}

export function applyHighlightColor(editor: Editor, color: string): void {
  const tone = colorToTone(color)
  if (tone) {
    editor.chain().focus().setHighlight({ tone, color: null }).run()
  } else {
    editor.chain().focus().setHighlight({ tone: null, color }).run()
  }
}

function highlightTargetColor(color: string): string {
  return (normalizeHexColor(color) ?? color).toLowerCase()
}

function markHighlightColor(attrs: { tone?: string | null; color?: string | null }): string | null {
  if (attrs.tone) return toneToColor(attrs.tone)?.toLowerCase() ?? null
  return normalizeHexColor(attrs.color)?.toLowerCase() ?? null
}

/**
 * 当前选区是不是整段都已经是目标高亮色。
 * 混色/无高亮都算“不是”，这样再点一次不同颜色时是改成新颜色，而不是误取消。
 */
function selectionHasHighlight(editor: Editor, target: string): boolean {
  const highlightType = editor.schema.marks.highlight
  if (!highlightType) return false
  const { from, to, empty, $from } = editor.state.selection
  const matches = (mark: { attrs: { tone?: string | null; color?: string | null } }) =>
    markHighlightColor(mark.attrs) === target
  if (empty) {
    const marks = editor.state.storedMarks ?? $from.marks()
    return marks.some((mark) => mark.type === highlightType && matches(mark))
  }
  let hasText = false
  let allMatch = true
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return
    hasText = true
    const mark = node.marks.find((candidate) => candidate.type === highlightType)
    if (!mark || !matches(mark)) allMatch = false
  })
  return hasText && allMatch
}

/**
 * 高亮开关：选区已经是这个颜色就取消；没有或不一致就设置为这个颜色。
 * 以实际渲染出来的颜色比较，<mark class="hltr-yellow"> 和 #fff3a3 视为同色。
 */
export function toggleHighlightColor(editor: Editor, color: string): void {
  const target = highlightTargetColor(color)
  if (selectionHasHighlight(editor, target)) {
    editor.chain().focus().unsetHighlight().run()
    return
  }
  applyHighlightColor(editor, color)
}

export function clearFormatting(editor: Editor): void {
  editor.chain().focus().unsetAllMarks().clearNodes().run()
}
