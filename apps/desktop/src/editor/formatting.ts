import type { Editor } from '@tiptap/core'
import { colorToTone } from './highlight'

export function applyTextColor(editor: Editor, color: string): void {
  const attrs = editor.getAttributes('styledText') as {
    color?: string | null
    fontSize?: string | null
  }
  editor
    .chain()
    .focus()
    .setStyledText({ color, fontSize: attrs.fontSize ?? null })
    .run()
}

export function applyHighlightColor(editor: Editor, color: string): void {
  const tone = colorToTone(color)
  if (tone) {
    editor.chain().focus().setHighlight({ tone, color: null }).run()
  } else {
    editor.chain().focus().setHighlight({ tone: null, color }).run()
  }
}

export function clearFormatting(editor: Editor): void {
  editor.chain().focus().unsetAllMarks().clearNodes().run()
}
