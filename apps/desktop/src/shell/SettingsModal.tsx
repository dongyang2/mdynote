import { useEffect, useRef, useState } from 'react'
import { Button, ColorPicker, Divider, InputNumber, Modal, Segmented, Slider, Switch, Tabs } from 'antd'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import type { AppSettings } from '../core/settings'
import {
  DEFAULT_SETTINGS,
  TAB_MAX_CHARS_MAX,
  TAB_MAX_CHARS_MIN,
  WINDOW_OPACITY_MAX,
  WINDOW_OPACITY_MIN,
} from '../core/settings'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_DEFINITIONS,
  shortcutFromEvent,
} from '../core/shortcuts'
import { APP_VERSION, FRAMEWORK_VERSIONS, webviewVersion } from '../core/appInfo'

interface SettingsModalProps {
  open: boolean
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
  onClose: () => void
  initialTab?: string
}

function LayoutPane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="setting-block">
      <div className="setting-title">标题间距</div>
      <div className="setting-desc">调整标题与上下正文之间的留白，实时生效。</div>

      <div className="setting-row">
        <span className="setting-label">标题上方</span>
        <Slider
          min={0}
          max={80}
          value={settings.headingGapTop}
          onChange={(value) => onChange({ headingGapTop: value })}
          className="setting-slider"
        />
        <InputNumber
          min={0}
          max={80}
          value={settings.headingGapTop}
          onChange={(value) => onChange({ headingGapTop: Number(value ?? 0) })}
          addonAfter="px"
          size="small"
          style={{ width: 96 }}
        />
      </div>

      <div className="setting-row">
        <span className="setting-label">标题下方</span>
        <Slider
          min={0}
          max={80}
          value={settings.headingGapBottom}
          onChange={(value) => onChange({ headingGapBottom: value })}
          className="setting-slider"
        />
        <InputNumber
          min={0}
          max={80}
          value={settings.headingGapBottom}
          onChange={(value) => onChange({ headingGapBottom: Number(value ?? 0) })}
          addonAfter="px"
          size="small"
          style={{ width: 96 }}
        />
      </div>

      <Button
        size="small"
        onClick={() =>
          onChange({
            headingGapTop: DEFAULT_SETTINGS.headingGapTop,
            headingGapBottom: DEFAULT_SETTINGS.headingGapBottom,
          })
        }
      >
        恢复默认间距
      </Button>
    </div>
  )
}

/**
 * 标题颜色用：点色块打开应用内调色板（与「字色 → 自定义」同一套面板），
 * 但没有确定/取消，选完即生效。避免走系统调色盘里的「取色器」。
 */
function InstantColorPicker({
  color,
  title,
  onChange,
}: {
  color: string
  title: string
  onChange: (color: string) => void
}) {
  const [draft, setDraft] = useState(color)

  useEffect(() => {
    setDraft(color)
  }, [color])

  return (
    <ColorPicker
      value={draft}
      disabledAlpha
      placement="bottomLeft"
      onChange={(next) => setDraft(next.toHexString())}
      onChangeComplete={(next) => onChange(next.toHexString())}
    >
      <button
        type="button"
        className="heading-color-trigger"
        style={{ background: draft }}
        title={title}
        aria-label={title}
      />
    </ColorPicker>
  )
}

function InlinePalettePicker({
  colors,
  value,
  onChange,
}: {
  colors: string[]
  value: string
  onChange: (colors: string[], value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [selectedIndex, setSelectedIndex] = useState(() =>
    Math.max(0, colors.findIndex((color) => color.toLowerCase() === value.toLowerCase())),
  )

  useEffect(() => {
    if (!open) setDraft(value)
  }, [value, open])

  useEffect(() => {
    const index = colors.findIndex(
      (color) => color.toLowerCase() === value.toLowerCase(),
    )
    if (index >= 0) setSelectedIndex(index)
  }, [colors, value])

  const openCustom = (next: boolean) => {
    if (next) {
      setDraft(value)
      const index = colors.findIndex(
        (color) => color.toLowerCase() === value.toLowerCase(),
      )
      setSelectedIndex(index >= 0 ? index : 0)
    }
    setOpen(next)
  }

  const panel = (panelContent: React.ReactNode) => (
    <div className="custom-color-panel">
      {panelContent}
      <div className="custom-color-actions">
        <Button
          size="small"
          onClick={() => {
            setDraft(value)
            setOpen(false)
          }}
        >
          取消
        </Button>
        <Button
          size="small"
          className="color-confirm-button"
          onClick={() => {
            const next = [...colors]
            const index = Math.min(selectedIndex, next.length - 1)
            next[index] = draft
            onChange(next, draft)
            setOpen(false)
          }}
        >
          确定
        </Button>
      </div>
    </div>
  )

  return (
    <div className="inline-palette-picker">
      <div className="settings-swatch-grid">
        {colors.slice(0, 12).map((color, index) => (
          <button
            key={`${index}-${color}`}
            type="button"
            className={`settings-swatch ${
              value.toLowerCase() === color.toLowerCase() ? 'selected' : ''
            }`}
            style={{ background: color }}
            title={color}
            aria-label={color}
            onClick={() => {
              setSelectedIndex(index)
              onChange(colors, color)
            }}
          />
        ))}
      </div>

      <ColorPicker
        value={draft}
        open={open}
        onOpenChange={openCustom}
        disabledAlpha
        placement="bottomLeft"
        onChange={(color) => setDraft(color.toHexString())}
        panelRender={(panelContent) => panel(panelContent)}
      >
        <button type="button" className="custom-color-trigger">
          <span
            className="custom-color-trigger-swatch"
            style={{ background: draft }}
          />
          自定义
        </button>
      </ColorPicker>
    </div>
  )
}

function HeadingColorsPane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <section className="palette-editor">
      <div className="setting-title">多级标题颜色</div>
      <div className="setting-desc">
        点色块打开调色板，选定即生效，无需确认。
      </div>
      <div className="heading-swatch-row">
        {settings.headingColors.map((color, index) => (
          <div className="heading-swatch-item" key={index}>
            <InstantColorPicker
              color={color}
              title={`标题 ${index + 1}`}
              onChange={(nextColor) => {
                const next = [...settings.headingColors]
                next[index] = nextColor
                onChange({ headingColors: next })
              }}
            />
            <span>H{index + 1}</span>
            <code>{color}</code>
          </div>
        ))}
      </div>
      <Button
        size="small"
        onClick={() =>
          onChange({ headingColors: [...DEFAULT_SETTINGS.headingColors] })
        }
      >
        恢复默认标题颜色
      </Button>
    </section>
  )
}

function ColorsPane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="setting-block color-subtabs">
      <Tabs
        size="small"
        items={[
          {
            key: 'text',
            label: '字色',
            children: (
              <section className="palette-editor">
                <div className="setting-title">默认文字颜色</div>
                <div className="setting-desc">
                  固定 12 个槽位，点击色块直接应用；「自定义」可覆写当前选中槽位，确定后生效。
                </div>
                <InlinePalettePicker
                  colors={settings.textPalette}
                  value={settings.defaultTextColor}
                  onChange={(colors, color) =>
                    onChange({ textPalette: colors, defaultTextColor: color })
                  }
                />
                <div className="palette-current">
                  当前默认
                  <span
                    className="palette-current-swatch"
                    style={{ background: settings.defaultTextColor }}
                  />
                  <code>{settings.defaultTextColor}</code>
                </div>
              </section>
            ),
          },
          {
            key: 'highlight',
            label: '高亮',
            children: (
              <section className="palette-editor">
                <div className="setting-title">默认高亮颜色</div>
                <div className="setting-desc">
                  固定 12 个槽位，点击色块直接应用；「自定义」可覆写当前选中槽位，确定后生效。
                </div>
                <InlinePalettePicker
                  colors={settings.highlightPalette}
                  value={settings.defaultHighlightColor}
                  onChange={(colors, color) =>
                    onChange({ highlightPalette: colors, defaultHighlightColor: color })
                  }
                />
                <div className="palette-current">
                  当前默认
                  <span
                    className="palette-current-swatch"
                    style={{ background: settings.defaultHighlightColor }}
                  />
                  <code>{settings.defaultHighlightColor}</code>
                </div>
              </section>
            ),
          },
          {
            key: 'headings',
            label: '多级标题',
            children: <HeadingColorsPane settings={settings} onChange={onChange} />,
          },
          {
            key: 'outline',
            label: '大纲',
            children: (
              <section className="palette-editor">
                <div className="setting-title">大纲当前标题颜色</div>
                <div className="setting-desc">
                  固定 8 个槽位，点击色块直接应用；「自定义」可覆写当前选中槽位，确定后生效。
                </div>
                <InlinePalettePicker
                  colors={settings.outlinePalette}
                  value={settings.outlineActiveColor}
                  onChange={(colors, color) =>
                    onChange({ outlinePalette: colors, outlineActiveColor: color })
                  }
                />
                <div className="palette-current">
                  当前
                  <span
                    className="palette-current-swatch"
                    style={{ background: settings.outlineActiveColor }}
                  />
                  <code>{settings.outlineActiveColor}</code>
                </div>
              </section>
            ),
          },
        ]}
      />
    </div>
  )
}

function InterfacePane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="setting-block">
      <div className="setting-title">窗口标题栏</div>
      <div className="setting-desc">
        关闭后隐藏应用内的「mdynote」品牌栏；顶部仍保留拖动区域和最小化/最大化/关闭按钮。
      </div>
      <div className="setting-row">
        <span className="setting-label">显示品牌栏</span>
        <Switch
          checked={settings.showAppHeader}
          onChange={(checked) => onChange({ showAppHeader: checked })}
        />
      </div>
      <div className="setting-desc">
        Windows 原生标题栏已移除，顶部由应用自绘：拖动空白区域移动窗口，双击空白区域切换最大化。
      </div>

      <Divider style={{ margin: '18px 0 14px' }} />

      <div className="setting-title">标签栏</div>
      <div className="setting-desc">
        IDE 式：标签多了自动换行，多行堆叠。浏览器 式：始终一行，标题不断压缩。
      </div>
      <div className="setting-row">
        <span className="setting-label">布局</span>
        <Segmented
          size="small"
          value={settings.tabMode}
          options={[
            { label: '堆叠多行', value: 'stacked' },
            { label: '单行', value: 'single' },
          ]}
          onChange={(value) =>
            onChange({ tabMode: value as 'stacked' | 'single' })
          }
        />
      </div>

      <div className="setting-desc" style={{ marginTop: 10 }}>
        标签宽度随标题文字自适应，超过上限时用省略号截断。
      </div>
      <div className="setting-row">
        <span className="setting-label">最大宽度</span>
        <Slider
          min={TAB_MAX_CHARS_MIN}
          max={TAB_MAX_CHARS_MAX}
          value={settings.tabMaxChars}
          onChange={(value) => onChange({ tabMaxChars: value })}
          className="setting-slider"
        />
        <InputNumber
          min={TAB_MAX_CHARS_MIN}
          max={TAB_MAX_CHARS_MAX}
          value={settings.tabMaxChars}
          onChange={(value) => {
            // 清空输入框时 value 为 null；此时不提交，避免用户接着输入时被默认值拼接。
            if (value === null) return
            onChange({ tabMaxChars: Number(value) })
          }}
          addonAfter="字"
          size="small"
          style={{ width: 96 }}
        />
      </div>
      <Button
        size="small"
        onClick={() =>
          onChange({ tabMaxChars: DEFAULT_SETTINGS.tabMaxChars })
        }
      >
        恢复默认宽度
      </Button>

      <Divider style={{ margin: '18px 0 14px' }} />

      <div className="setting-title">窗口透明度</div>
      <div className="setting-desc">
        调低后整个客户端会透出背后的桌面，100% 为完全不透明；仅桌面客户端生效。
      </div>
      <div className="setting-row">
        <span className="setting-label">透明度</span>
        <Slider
          min={Math.round(WINDOW_OPACITY_MIN * 100)}
          max={Math.round(WINDOW_OPACITY_MAX * 100)}
          step={1}
          value={Math.round(settings.windowOpacity * 100)}
          onChange={(value) => onChange({ windowOpacity: value / 100 })}
          className="setting-slider"
        />
        <InputNumber
          min={Math.round(WINDOW_OPACITY_MIN * 100)}
          max={Math.round(WINDOW_OPACITY_MAX * 100)}
          value={Math.round(settings.windowOpacity * 100)}
          onChange={(value) => {
            if (value === null) return
            onChange({ windowOpacity: Number(value) / 100 })
          }}
          addonAfter="%"
          size="small"
          style={{ width: 96 }}
        />
      </div>
      <Button
        size="small"
        onClick={() => onChange({ windowOpacity: 1 })}
      >
        恢复不透明
      </Button>

      <Divider style={{ margin: '18px 0 14px' }} />

      <div className="setting-title">默认布局</div>
      <div className="setting-desc">
        分别设置文件目录和大纲在新笔记区、首次打开时是否全部折叠；已有布局记录不会被覆盖。
      </div>
      <div className="setting-row">
        <span className="setting-label">文件目录默认全部折叠</span>
        <Switch
          checked={settings.defaultTreeCollapsed}
          onChange={(checked) => onChange({ defaultTreeCollapsed: checked })}
        />
      </div>
      <div className="setting-row">
        <span className="setting-label">大纲默认全部折叠</span>
        <Switch
          checked={settings.defaultOutlineCollapsed}
          onChange={(checked) => onChange({ defaultOutlineCollapsed: checked })}
        />
      </div>
    </div>
  )
}

function FileSystemPane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="setting-block">
      <div className="setting-title">文件显示</div>
      <div className="setting-desc">
        控制左栏显示哪些文件；Markdown 笔记始终显示，隐藏的文件仍可通过标签页和全局搜索使用。
      </div>
      <div className="setting-row">
        <span className="setting-label">显示非 Markdown 文件</span>
        <Switch
          checked={settings.showNonMarkdownFiles}
          onChange={(checked) => onChange({ showNonMarkdownFiles: checked })}
        />
      </div>
      <div className="setting-row">
        <span className="setting-label">显示 .txt 文件</span>
        <Switch
          checked={settings.showTxtFiles}
          onChange={(checked) => onChange({ showTxtFiles: checked })}
        />
      </div>

      <Divider style={{ margin: '18px 0 14px' }} />

      <div className="setting-title">文件夹 ID</div>
      <div className="setting-row">
        <span className="setting-label">使用文件夹稳定 ID</span>
        <Switch
          checked={settings.folderIdsEnabled}
          onChange={(checked) => onChange({ folderIdsEnabled: checked })}
        />
      </div>
      <div className="setting-desc">
        关闭后，文件夹内不再生成 `.mdynote-id`；同时，在系统文件管理器中移动文件夹后，该文件夹的创建时间将被刷新。
      </div>
    </div>
  )
}

function AboutPane() {
  const [frameworksOpen, setFrameworksOpen] = useState(false)
  const webview = webviewVersion()
  const frameworks = webview
    ? [...FRAMEWORK_VERSIONS, { name: 'WebView2', version: webview }]
    : [...FRAMEWORK_VERSIONS]

  return (
    <div className="setting-block about-pane">
      <div className="about-product">mdynote</div>
      <div className="about-version">版本 {APP_VERSION}</div>
      <button
        type="button"
        className="about-frameworks-toggle"
        aria-expanded={frameworksOpen}
        onClick={() => setFrameworksOpen((value) => !value)}
      >
        框架版本
        {frameworksOpen ? <UpOutlined /> : <DownOutlined />}
      </button>
      {frameworksOpen && (
        <div className="about-frameworks" role="list">
          {frameworks.map((framework) => (
            <div className="about-framework-row" role="listitem" key={framework.name}>
              <span className="about-framework-name">{framework.name}</span>
              <span className="about-framework-version">{framework.version}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ShortcutRecorder({
  value,
  onChange,
  onReset,
}: {
  value: string
  onChange: (value: string) => void
  onReset: () => void
}) {
  const [recording, setRecording] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (recording) buttonRef.current?.focus()
  }, [recording])

  return (
    <div className="shortcut-recorder">
      <button
        ref={buttonRef}
        type="button"
        className={`shortcut-key ${recording ? 'recording' : ''}`}
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return
          event.preventDefault()
          event.stopPropagation()

          if (event.key === 'Escape') {
            setRecording(false)
            return
          }

          const combo = shortcutFromEvent(event.nativeEvent)
          if (!combo) return
          onChange(combo)
          setRecording(false)
        }}
      >
        {recording ? '按下快捷键…' : value}
      </button>
      <Button size="small" type="text" onClick={onReset}>
        重置
      </Button>
    </div>
  )
}

function ShortcutsPane({
  settings,
  onChange,
}: {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="setting-block">
      {SHORTCUT_DEFINITIONS.map((definition) => (
        <div className="shortcut-row" key={definition.id}>
          <div className="shortcut-info">
            <div className="shortcut-label">{definition.label}</div>
            <div className="shortcut-desc">{definition.description}</div>
          </div>
          <ShortcutRecorder
            value={settings.shortcuts[definition.id]}
            onChange={(combo) =>
              onChange({
                shortcuts: { ...settings.shortcuts, [definition.id]: combo },
              })
            }
            onReset={() =>
              onChange({
                shortcuts: {
                  ...settings.shortcuts,
                  [definition.id]: DEFAULT_SHORTCUTS[definition.id],
                },
              })
            }
          />
        </div>
      ))}
    </div>
  )
}

export function SettingsModal({
  open,
  settings,
  onChange,
  onClose,
  initialTab = 'layout',
}: SettingsModalProps) {
  const dragOffsetRef = useRef({ x: 0, y: 0 })

  // Ant Design 6 的 Modal 没有内置 draggable，这里只让标题栏拖动：
  // 直接改 .ant-modal 的 transform，不走 React state，拖动时不会重渲染整个设置面板。
  // 监听挂在 document 上，避免 Modal 的 portal 尚未挂载时找不到 header。
  useEffect(() => {
    if (!open) return

    let drag: {
      modal: HTMLElement
      pointerX: number
      pointerY: number
      offsetX: number
      offsetY: number
      minX: number
      maxX: number
      minY: number
      maxY: number
    } | null = null

    dragOffsetRef.current = { x: 0, y: 0 }

    const clamp = (value: number, min: number, max: number) => {
      const lower = Math.min(min, max)
      const upper = Math.max(min, max)
      return Math.min(Math.max(value, lower), upper)
    }

    const endDrag = () => {
      if (!drag) return
      drag = null
      document.body.classList.remove('settings-modal-dragging')
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = event.target as HTMLElement | null
      const header = target?.closest<HTMLElement>(
        '.settings-modal-root .ant-modal-header',
      )
      if (!header) return
      if (target?.closest('.ant-modal-close')) return
      const modal = header.closest<HTMLElement>('.ant-modal')
      if (!modal) return

      const rect = modal.getBoundingClientRect()
      const headerHeight = header.getBoundingClientRect().height
      const offset = dragOffsetRef.current
      const baseLeft = rect.left - offset.x
      const baseTop = rect.top - offset.y
      // 只保证标题栏始终留在视口里，避免窗口比屏幕高时拖动被底部边界“顶”上去。
      const keepVisible = 80
      drag = {
        modal,
        pointerX: event.clientX,
        pointerY: event.clientY,
        offsetX: offset.x,
        offsetY: offset.y,
        minX: keepVisible - baseLeft - rect.width,
        maxX: window.innerWidth - keepVisible - baseLeft,
        minY: 8 - baseTop,
        maxY: window.innerHeight - 8 - baseTop - headerHeight,
      }
      document.body.classList.add('settings-modal-dragging')
      event.preventDefault()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!drag) return
      if (event.buttons === 0) {
        endDrag()
        return
      }
      const x = clamp(
        drag.offsetX + event.clientX - drag.pointerX,
        drag.minX,
        drag.maxX,
      )
      const y = clamp(
        drag.offsetY + event.clientY - drag.pointerY,
        drag.minY,
        drag.maxY,
      )
      dragOffsetRef.current = { x, y }
      drag.modal.style.transform = `translate(${x}px, ${y}px)`
    }

    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    window.addEventListener('blur', endDrag)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      window.removeEventListener('blur', endDrag)
      endDrag()
      // 关闭设置窗口时复位，下次打开仍从居中位置开始。
      const modal = document.querySelector<HTMLElement>(
        '.settings-modal-root .ant-modal',
      )
      if (modal) modal.style.transform = ''
      dragOffsetRef.current = { x: 0, y: 0 }
    }
  }, [open])

  return (
    <Modal
      open={open}
      title="设置"
      footer={null}
      onCancel={onClose}
      width={660}
      rootClassName="settings-modal-root"
    >
      <Tabs
        tabPosition="left"
        defaultActiveKey={initialTab}
        className="settings-tabs"
        items={[
          {
            key: 'ui',
            label: '界面',
            children: <InterfacePane settings={settings} onChange={onChange} />,
          },
          {
            key: 'filesystem',
            label: '文件系统',
            children: <FileSystemPane settings={settings} onChange={onChange} />,
          },
          {
            key: 'colors',
            label: '默认颜色',
            children: <ColorsPane settings={settings} onChange={onChange} />,
          },
          {
            key: 'shortcuts',
            label: '快捷键',
            children: <ShortcutsPane settings={settings} onChange={onChange} />,
          },
          {
            key: 'layout',
            label: '排版',
            children: <LayoutPane settings={settings} onChange={onChange} />,
          },
          {
            key: 'about',
            label: '关于',
            children: <AboutPane />,
          },
        ]}
      />
    </Modal>
  )
}
