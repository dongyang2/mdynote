import defaults from '../config/shortcuts.json'

export type ShortcutAction =
  | 'newNote'
  | 'newFolder'
  | 'save'
  | 'saveAs'
  | 'closeTab'
  | 'togglePreview'
  | 'toggleOutline'
  | 'openSettings'
  | 'focusBody'
  | 'renameFile'
  | 'applyTextColor'
  | 'applyHighlight'
  | 'clearFormatting'
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'insertInlineMath'
  | 'insertBlockMath'
  | 'findInFile'
  | 'openGlobalSearch'

export interface ShortcutDefinition {
  id: ShortcutAction
  label: string
  description: string
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'newNote', label: '新建笔记', description: '在当前文件夹（或根目录）新建笔记' },
  { id: 'newFolder', label: '新建文件夹', description: '在当前文件夹（或根目录）新建文件夹' },
  { id: 'save', label: '保存', description: '保存当前笔记' },
  { id: 'saveAs', label: '另存为', description: '导出当前笔记为 .md 文件' },
  { id: 'closeTab', label: '关闭标签', description: '关闭当前标签页' },
  { id: 'togglePreview', label: '显示/隐藏 Markdown 输出', description: '切换底部 Markdown 面板' },
  { id: 'toggleOutline', label: '显示/隐藏大纲', description: '折叠或展开右侧大纲' },
  { id: 'openSettings', label: '打开设置', description: '打开设置窗口' },
  { id: 'focusBody', label: '编辑正文', description: '把焦点移到正文编辑器' },
  { id: 'renameFile', label: '重命名文件', description: '在文件目录中就地重命名当前笔记，选中文件名等待修改' },
  { id: 'applyTextColor', label: '应用默认字色', description: '给选区应用当前默认文字颜色' },
  { id: 'applyHighlight', label: '应用默认高亮', description: '给选区应用当前默认高亮色' },
  { id: 'clearFormatting', label: '清除格式', description: '清除选区的所有格式' },
  { id: 'paragraph', label: '正文（第 7 档）', description: '把当前块设为正文；Markdown 标题最多 6 级' },
  { id: 'heading1', label: '内容标题 1', description: '把当前块设为 H1' },
  { id: 'heading2', label: '内容标题 2', description: '把当前块设为 H2' },
  { id: 'heading3', label: '内容标题 3', description: '把当前块设为 H3' },
  { id: 'heading4', label: '内容标题 4', description: '把当前块设为 H4' },
  { id: 'heading5', label: '内容标题 5', description: '把当前块设为 H5' },
  { id: 'heading6', label: '内容标题 6', description: '把当前块设为 H6' },
  { id: 'insertInlineMath', label: '插入行内公式', description: '打开输入框，插入 $...$ 行内公式' },
  { id: 'insertBlockMath', label: '插入块级公式', description: '打开输入框，插入 $$...$$ 块级公式' },
  { id: 'findInFile', label: '文件内查找', description: '仅搜索当前文件正文（不含文件标题）' },
  { id: 'openGlobalSearch', label: '全局搜索', description: '搜索所有 txt/markdown 的标题与正文' },
]

export const DEFAULT_SHORTCUTS = defaults as Record<ShortcutAction, string>

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta'])

function normalizeKey(key: string): string {
  if (key === ' ' || key === 'Spacebar') return 'Space'
  if (key === 'Escape') return 'Escape'
  if (key.length === 1) {
    const upper = key.toUpperCase()
    return upper === ' ' ? 'Space' : upper
  }
  return key
}

export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const key = normalizeKey(event.key)
  if (!key) return null

  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.metaKey) parts.push('Meta')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

export function shortcutsEqual(event: KeyboardEvent, shortcut: string): boolean {
  return shortcutFromEvent(event) === shortcut
}

function isShortcutString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 40
}

export function normalizeShortcuts(input: unknown): Record<ShortcutAction, string> {
  const result = { ...DEFAULT_SHORTCUTS }
  if (!input || typeof input !== 'object') return result
  for (const definition of SHORTCUT_DEFINITIONS) {
    const value = (input as Record<string, unknown>)[definition.id]
    if (isShortcutString(value)) result[definition.id] = value
  }
  return result
}
