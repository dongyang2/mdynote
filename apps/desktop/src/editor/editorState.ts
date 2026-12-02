import type { Editor } from '@tiptap/core'

export interface HeadingInfo {
  level: number
  text: string
  pos: number
}

export interface EditorStateSnapshot {
  from: number
  to: number
  line: number
  column: number
  totalLines: number
  charCount: number
  headings: HeadingInfo[]
  activeHeading: HeadingInfo | null
}

/** 光标所在章节 = 光标之前（含光标处）的最后一个标题 */
export function findActiveHeading(
  headings: HeadingInfo[],
  from: number,
): HeadingInfo | null {
  let active: HeadingInfo | null = null
  for (const heading of headings) {
    if (heading.pos > from) break
    active = heading
  }
  return active
}

/**
 * 光标相关信息的唯一入口。
 * 大纲高亮、状态栏行列/总行数、字符数都读这里，避免多处各算一套。
 */
const headingsCache = new WeakMap<object, HeadingInfo[]>()
const textStatsCache = new WeakMap<object, { charCount: number; totalLines: number }>()

function getHeadings(doc: object): HeadingInfo[] {
  const cached = headingsCache.get(doc)
  if (cached) return cached
  const headings: HeadingInfo[] = []
  ;(doc as Editor['state']['doc']).descendants((node, pos) => {
    if (node.type.name === 'heading') {
      headings.push({
        level: Number(node.attrs.level) || 1,
        text: node.textContent || '(空标题)',
        pos,
      })
    }
  })
  headingsCache.set(doc, headings)
  return headings
}

function getTextStats(editor: Editor): { charCount: number; totalLines: number } {
  const doc = editor.state.doc
  const cached = textStatsCache.get(doc)
  if (cached) return cached
  const fullText = doc.textBetween(0, doc.content.size, '\n', '\n')
  const stats = {
    totalLines: Math.max(1, fullText.split('\n').length),
    charCount: editor.getText().replace(/\s/g, '').length,
  }
  textStatsCache.set(doc, stats)
  return stats
}

export function readEditorState(editor: Editor): EditorStateSnapshot {
  const { from, to } = editor.state.selection
  const doc = editor.state.doc

  const headings = getHeadings(doc)

  const textBefore = doc.textBetween(0, from, '\n', '\n')
  const line = textBefore.split('\n').length
  const lastBreak = textBefore.lastIndexOf('\n')
  const column = textBefore.length - lastBreak

  const { charCount, totalLines } = getTextStats(editor)

  return {
    from,
    to,
    line,
    column,
    totalLines,
    charCount,
    headings,
    activeHeading: findActiveHeading(headings, from),
  }
}
