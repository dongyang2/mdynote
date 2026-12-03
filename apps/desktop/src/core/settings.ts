import {
  DEFAULT_HIGHLIGHT_PALETTE,
  DEFAULT_OUTLINE_PALETTE,
  DEFAULT_TEXT_PALETTE,
  normalizeHexColor,
} from './colors'
import { readWorkspaceFile, writeWorkspaceFile } from './notebook'
import {
  DEFAULT_SHORTCUTS,
  normalizeShortcuts,
  type ShortcutAction,
} from './shortcuts'

export interface AppSettings {
  /** 标题上方间距（px） */
  headingGapTop: number
  /** 标题下方间距（px） */
  headingGapBottom: number
  /** H1–H6 默认颜色 */
  headingColors: string[]
  /** 顶部「字色」色块点击时直接应用的颜色 */
  defaultTextColor: string
  /** 顶部「高亮」色块点击时直接应用的颜色 */
  defaultHighlightColor: string
  /** 字色下拉里的可选颜色 */
  textPalette: string[]
  /** 高亮下拉里的可选颜色 */
  highlightPalette: string[]
  /** 右侧大纲里“光标所在标题”的高亮颜色 */
  outlineActiveColor: string
  /** 大纲调色盘的 8 个可覆写槽位 */
  outlinePalette: string[]
  /** 是否显示应用内标题栏（品牌栏） */
  showAppHeader: boolean
  /** 新笔记区/无布局记录时，左侧文件目录默认全部折叠 */
  defaultTreeCollapsed: boolean
  /** 新笔记区/无布局记录时，右侧大纲默认全部折叠 */
  defaultOutlineCollapsed: boolean
  /** 标签栏布局：stacked=IDEA 式多行，single=Chrome 式单行 */
  tabMode: 'stacked' | 'single'
  /** 文件目录是否显示非 Markdown 的任意格式文件（不含 .txt） */
  showNonMarkdownFiles: boolean
  /** 文件目录是否显示 .txt 文件 */
  showTxtFiles: boolean
  /** 是否为文件夹生成/使用 .mdynote-id 稳定 ID */
  folderIdsEnabled: boolean
  /** 标签标题最大宽度（字）：标签随文字自适应，超过该宽度省略号截断 */
  tabMaxChars: number
  /** 窗口整体透明度，1 为不透明，0.4 为最透明（仅桌面客户端生效） */
  windowOpacity: number
  /** 可配置快捷键 */
  shortcuts: Record<ShortcutAction, string>
}

export const DEFAULT_SETTINGS: AppSettings = {
  headingGapTop: 15,
  headingGapBottom: 10,
  headingColors: ['#000000', '#eadf75', '#95bf9d', '#1478bc', '#da7603', '#cb3ede'],
  defaultTextColor: '#af9388',
  defaultHighlightColor: DEFAULT_HIGHLIGHT_PALETTE[0],
  textPalette: DEFAULT_TEXT_PALETTE,
  highlightPalette: DEFAULT_HIGHLIGHT_PALETTE,
  outlineActiveColor: '#476297',
  outlinePalette: DEFAULT_OUTLINE_PALETTE,
  showAppHeader: true,
  defaultTreeCollapsed: true,
  defaultOutlineCollapsed: true,
  tabMode: 'stacked',
  showNonMarkdownFiles: true,
  showTxtFiles: true,
  folderIdsEnabled: true,
  tabMaxChars: 9,
  windowOpacity: 1,
  shortcuts: DEFAULT_SHORTCUTS,
}

export const TAB_MAX_CHARS_MIN = 2
export const TAB_MAX_CHARS_MAX = 40
export const WINDOW_OPACITY_MIN = 0.4
export const WINDOW_OPACITY_MAX = 1

const STORAGE_KEY = 'mdynote.settings.v1'
const LEGACY_STORAGE_KEY = 'mnote.settings.v1'
export const SETTINGS_PATH = '.mdynote/local/settings.json'

function clamp(value: unknown, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(80, Math.max(0, Math.round(number)))
}

function clampTabMaxChars(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return DEFAULT_SETTINGS.tabMaxChars
  return Math.min(
    TAB_MAX_CHARS_MAX,
    Math.max(TAB_MAX_CHARS_MIN, Math.round(number)),
  )
}

function clampWindowOpacity(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return DEFAULT_SETTINGS.windowOpacity
  return Math.min(
    WINDOW_OPACITY_MAX,
    Math.max(WINDOW_OPACITY_MIN, Math.round(number * 100) / 100),
  )
}

function normalizeSlots(input: unknown, fallback: string[], length: number): string[] {
  const values = Array.isArray(input) ? input : []
  return Array.from({ length }, (_, index) => {
    const value = values[index]
    return (
      (typeof value === 'string' ? normalizeHexColor(value) : null) ??
      fallback[index] ??
      fallback[0]
    ).toLowerCase()
  })
}

export function normalizeSettings(
  input: Partial<AppSettings> | null | undefined,
): AppSettings {
  const defaultTextColor =
    normalizeHexColor(input?.defaultTextColor) ?? DEFAULT_SETTINGS.defaultTextColor
  const defaultHighlightColor =
    normalizeHexColor(input?.defaultHighlightColor) ??
    DEFAULT_SETTINGS.defaultHighlightColor
  const outlineActiveColor =
    normalizeHexColor(input?.outlineActiveColor) ??
    DEFAULT_SETTINGS.outlineActiveColor

  return {
    headingGapTop: clamp(input?.headingGapTop, DEFAULT_SETTINGS.headingGapTop),
    headingGapBottom: clamp(input?.headingGapBottom, DEFAULT_SETTINGS.headingGapBottom),
    headingColors: Array.from({ length: 6 }, (_, index) => {
      const value = Array.isArray(input?.headingColors) ? input?.headingColors[index] : null
      return normalizeHexColor(value) ?? DEFAULT_SETTINGS.headingColors[index]
    }),
    defaultTextColor,
    defaultHighlightColor,
    textPalette: normalizeSlots(input?.textPalette, DEFAULT_TEXT_PALETTE, 12),
    highlightPalette: normalizeSlots(
      input?.highlightPalette,
      DEFAULT_HIGHLIGHT_PALETTE,
      12,
    ),
    outlineActiveColor,
    outlinePalette: normalizeSlots(input?.outlinePalette, DEFAULT_OUTLINE_PALETTE, 8),
    showAppHeader: input?.showAppHeader !== false,
    defaultTreeCollapsed:
      typeof input?.defaultTreeCollapsed === 'boolean'
        ? input.defaultTreeCollapsed
        : (input as { defaultPanelsCollapsed?: boolean } | null | undefined)
            ?.defaultPanelsCollapsed !== false,
    defaultOutlineCollapsed:
      typeof input?.defaultOutlineCollapsed === 'boolean'
        ? input.defaultOutlineCollapsed
        : (input as { defaultPanelsCollapsed?: boolean } | null | undefined)
            ?.defaultPanelsCollapsed !== false,
    tabMode: input?.tabMode === 'single' ? 'single' : 'stacked',
    showNonMarkdownFiles: input?.showNonMarkdownFiles !== false,
    showTxtFiles: input?.showTxtFiles !== false,
    folderIdsEnabled: input?.folderIdsEnabled !== false,
    tabMaxChars: clampTabMaxChars(input?.tabMaxChars),
    windowOpacity: clampWindowOpacity(input?.windowOpacity),
    shortcuts: normalizeShortcuts(input?.shortcuts),
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ??
      localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!raw) return normalizeSettings(DEFAULT_SETTINGS)
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return normalizeSettings({ ...DEFAULT_SETTINGS, ...parsed })
  } catch {
    return normalizeSettings(DEFAULT_SETTINGS)
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // 原型阶段忽略 localStorage 失败
  }
}


export async function loadNotebookSettings(root: string): Promise<AppSettings | null> {
  try {
    const raw = await readWorkspaceFile(root, SETTINGS_PATH)
    return normalizeSettings(JSON.parse(raw) as Partial<AppSettings>)
  } catch {
    return null
  }
}

export async function saveNotebookSettings(
  root: string,
  settings: AppSettings,
): Promise<void> {
  await writeWorkspaceFile(
    root,
    SETTINGS_PATH,
    `${JSON.stringify(settings, null, 2)}\n`,
  )
}
