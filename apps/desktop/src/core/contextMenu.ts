export interface ContextMenuPlacementInput {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export interface ContextMenuPlacement {
  left: number
  top: number
  /** 菜单底部碰到下边界时为 true，表示向上展开。 */
  flipped: boolean
}

/**
 * 固定定位的右键菜单贴边计算。
 * 下边界用 WebView 可视区域底边（Windows 上已经在任务栏上方）；
 * 菜单底部到达或超过边界时整体翻到鼠标上方。
 */
export function placeContextMenu({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  margin = 8,
}: ContextMenuPlacementInput): ContextMenuPlacement {
  const maxLeft = Math.max(margin, viewportWidth - width - margin)
  const left = Math.min(Math.max(margin, x), maxLeft)
  const boundary = viewportHeight - margin
  const flipped = y + height >= boundary
  const top = flipped ? Math.max(margin, y - height) : y
  return { left, top, flipped }
}
