import type { AppSettings } from './settings'
import type { WorkspaceItem } from './mockWorkspace'

/** .txt 走独立开关；其他非 Markdown 文件走通用开关。 */
export function isTreeItemVisible(
  item: WorkspaceItem,
  settings: Pick<AppSettings, 'showNonMarkdownFiles' | 'showTxtFiles'>,
): boolean {
  if (item.kind === 'folder') return true
  if (item.kind === 'file') return settings.showNonMarkdownFiles
  if (/\.txt$/i.test(item.path)) return settings.showTxtFiles
  return true
}

export function filterTreeItems(
  items: WorkspaceItem[],
  settings: Pick<AppSettings, 'showNonMarkdownFiles' | 'showTxtFiles'>,
): WorkspaceItem[] {
  return items.filter((item) => isTreeItemVisible(item, settings))
}
