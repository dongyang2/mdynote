/**
 * 点击正文两侧/下方的空白区域时的光标定位。
 *
 * ProseMirror 只处理落在自己 DOM（.mdynote-prosemirror）里的点击；
 * 空白列属于外层滚动容器 `.editor-scroll`，点击完全不会产生选区，
 * 表现为"点空白处没反应、必须双击"。
 *
 * 这里把横坐标夹到编辑器内容宽度内再问 PM 要位置，
 * PM 会按纵坐标解析出该行（视觉行）最接近的文本位置——也就是行尾/行首。
 */
export interface BlankAreaView {
  dom: HTMLElement
  state: { doc: { content: { size: number } } }
  posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null
}

export function blankAreaPosition(
  view: BlankAreaView,
  point: { x: number; y: number },
): number | null {
  const rect = view.dom.getBoundingClientRect()
  if (rect.width <= 0) return null
  const left = Math.min(Math.max(point.x, rect.left + 2), rect.right - 2)
  const coords = view.posAtCoords({ left, top: point.y })
  if (coords) return coords.pos
  // 点得比文档还靠下：落到文末
  return view.state.doc.content.size
}
