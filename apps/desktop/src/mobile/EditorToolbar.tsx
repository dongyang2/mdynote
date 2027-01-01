/**
 * 移动端编辑工具栏。
 *
 * 只放「打字时最常用、平板上也好点」的那几样：段落类型、字号、字色、高亮、
 * 加粗/斜体/删除线、两个列表、代码块、插入图片。表格、公式、模板这些桌面端的
 * 高级功能不放——手机上点不过来。
 *
 * 命令本身全部复用桌面端的扩展（styledText / highlight / StarterKit），
 * 所以格式写回 Markdown 的规则和桌面端完全一致。
 */
import { useEffect, useReducer, useState } from 'react'
import {
  BoldOutlined,
  CheckOutlined,
  DownOutlined,
  CodeOutlined,
  FontColorsOutlined,
  HighlightOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  PictureOutlined,
  RedoOutlined,
  StrikethroughOutlined,
  UndoOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import type { Editor } from '@tiptap/core'
import { DEFAULT_HIGHLIGHT_PALETTE, DEFAULT_TEXT_PALETTE } from '../core/colors'
import { colorToTone } from '../editor/highlight'
import AnchoredPicker, { type AnchoredPickerState } from '../editor/AnchoredPicker'

const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px']

interface Props {
  editor: Editor
  /** 进编辑态 + 执行命令的包装（浏览态点工具栏要先切到编辑态）。 */
  onCommand: (run: (editor: Editor) => void) => void
  onInsertImage: () => void
  /** 点到工具栏的空白处（没点在按钮/输入框上）→ 退出到浏览态。 */
  onDismissEditing?: () => void
}

type Palette = { title: string; colors: string[]; apply: (editor: Editor, color: string) => void }

export default function EditorToolbar({
  editor,
  onCommand,
  onInsertImage,
  onDismissEditing,
}: Props) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  const [palette, setPalette] = useState<Palette | null>(null)
  // 段落/字号的小浮层：锚在按钮上方，比原生 select 好看，也不用跳出页面
  const [picker, setPicker] = useState<AnchoredPickerState | null>(null)

  // 只关心激活态：事务/选区变化时下一帧重渲染
  useEffect(() => {
    let frame = 0
    const update = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        force()
      })
    }
    editor.on('transaction', update)
    editor.on('selectionUpdate', update)
    return () => {
      editor.off('transaction', update)
      editor.off('selectionUpdate', update)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [editor])

  const styleAttrs = editor.getAttributes('styledText') as {
    color?: string | null
    fontSize?: string | null
  }
  const highlightAttrs = editor.getAttributes('highlight') as { color?: string | null }

  const setStyle = (patch: { color?: string | null; fontSize?: string | null }) => {
    onCommand((target) => {
      const attrs = target.getAttributes('styledText') as {
        color?: string | null
        fontSize?: string | null
      }
      const next = { color: attrs.color ?? null, fontSize: attrs.fontSize ?? null, ...patch }
      if (!next.color && !next.fontSize) {
        target.chain().focus().unsetStyledText().run()
      } else {
        target.chain().focus().setStyledText(next).run()
      }
    })
  }

  const applyHighlight = (color: string) => {
    onCommand((target) => {
      const tone = colorToTone(color)
      if (tone) target.chain().focus().setHighlight({ tone, color: null }).run()
      else target.chain().focus().setHighlight({ tone: null, color }).run()
    })
  }

  const headingLevel = [1, 2, 3, 4, 5, 6].find((level) =>
    editor.isActive('heading', { level }),
  )
  // 没选标题时显示占位文字「标题」，没设字号时显示「字号」（和桌面端 Select 的 placeholder 语义一致）
  const blockLabel = headingLevel ? `标题 ${headingLevel}` : '标题'

  const blockOptions = [
    { value: 'p', label: '正文' },
    ...[1, 2, 3, 4, 5, 6].map((level) => ({ value: String(level), label: `标题 ${level}` })),
  ]
  const sizeOptions = [
    { value: 'default', label: '默认' },
    ...FONT_SIZES.map((size) => ({ value: size, label: size.replace('px', '') })),
  ]

  const pickBlock = (value: string) => {
    setPicker(null)
    onCommand((target) => {
      if (value === 'p') target.chain().focus().setParagraph().run()
      else
        target
          .chain()
          .focus()
          .toggleHeading({ level: Number(value) as 1 | 2 | 3 | 4 | 5 | 6 })
          .run()
    })
  }

  const pickSize = (value: string) => {
    setPicker(null)
    setStyle({ fontSize: value === 'default' ? null : value })
  }

  return (
    <>
      <div
        style={BAR}
        className="mobile-editor-toolbar"
        onClick={(event) => {
          const target = event.target as HTMLElement | null
          if (!target || typeof target.closest !== 'function') return
          // 点在按钮/输入框上各管各的；空白处才算「收起编辑」
          if (target.closest('button, select, input, textarea, a')) return
          onDismissEditing?.()
        }}
      >
        <div style={ROW}>
          <button
            type="button"
            aria-label="段落类型"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setPicker({
                left: rect.left,
                bottom: window.innerHeight - rect.top + 6,
                options: blockOptions,
                value: headingLevel ? String(headingLevel) : '',
                width: 148,
                onPick: pickBlock,
              })
            }}
            style={TRIGGER}
          >
            {blockLabel}
            <DownOutlined style={{ marginLeft: 4, fontSize: 10, color: '#a39a8b' }} />
          </button>

          <button
            type="button"
            aria-label="字号"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setPicker({
                left: rect.left,
                bottom: window.innerHeight - rect.top + 6,
                options: sizeOptions,
                value: styleAttrs.fontSize ?? '',
                width: 112,
                onPick: pickSize,
              })
            }}
            style={TRIGGER}
          >
            {styleAttrs.fontSize ? styleAttrs.fontSize.replace('px', '') : '字号'}
            <DownOutlined style={{ marginLeft: 4, fontSize: 10, color: '#a39a8b' }} />
          </button>

          <button
            type="button"
            aria-label="字色"
            onClick={() =>
              setPalette({
                title: '字色',
                colors: DEFAULT_TEXT_PALETTE,
                apply: (target: Editor, color: string) => {
                  const attrs = target.getAttributes('styledText') as {
                    fontSize?: string | null
                  }
                  target.chain().focus().setStyledText({ color, fontSize: attrs.fontSize ?? null }).run()
                },
              })
            }
            style={{ ...TOOL, color: styleAttrs.color ?? INK }}
          >
            <FontColorsOutlined />
          </button>

          <button
            type="button"
            aria-label="高亮"
            onClick={() =>
              setPalette({
                title: '高亮',
                colors: DEFAULT_HIGHLIGHT_PALETTE,
                apply: (target: Editor, color: string) => {
                  const tone = colorToTone(color)
                  if (tone) target.chain().focus().setHighlight({ tone, color: null }).run()
                  else target.chain().focus().setHighlight({ tone: null, color }).run()
                },
              })
            }
            style={{ ...TOOL, color: highlightAttrs.color ?? '#d9b64a' }}
          >
            <HighlightOutlined />
          </button>

        </div>

        <div style={ROW}>
          <button
            type="button"
            aria-label="撤销"
            disabled={!editor.can().undo()}
            onClick={() => onCommand((target) => target.chain().focus().undo().run())}
            style={{ ...TOOL, width: 40, opacity: editor.can().undo() ? 1 : 0.35 }}
          >
            <UndoOutlined />
          </button>
          <button
            type="button"
            aria-label="重做"
            disabled={!editor.can().redo()}
            onClick={() => onCommand((target) => target.chain().focus().redo().run())}
            style={{ ...TOOL, width: 40, opacity: editor.can().redo() ? 1 : 0.35 }}
          >
            <RedoOutlined />
          </button>
          <button
            type="button"
            aria-label="加粗"
            onClick={() => onCommand((target) => target.chain().focus().toggleBold().run())}
            style={{ ...TOOL, width: 40, color: editor.isActive('bold') ? ACCENT : INK }}
          >
            <BoldOutlined />
          </button>
          <button
            type="button"
            aria-label="斜体"
            onClick={() => onCommand((target) => target.chain().focus().toggleItalic().run())}
            style={{ ...TOOL, width: 40, color: editor.isActive('italic') ? ACCENT : INK }}
          >
            <ItalicOutlined />
          </button>
          <button
            type="button"
            aria-label="删除线"
            onClick={() => onCommand((target) => target.chain().focus().toggleStrike().run())}
            style={{ ...TOOL, width: 40, color: editor.isActive('strike') ? ACCENT : INK }}
          >
            <StrikethroughOutlined />
          </button>
          <button
            type="button"
            aria-label="无序列表"
            onClick={() => onCommand((target) => target.chain().focus().toggleBulletList().run())}
            style={{ ...TOOL, width: 40, color: editor.isActive('bulletList') ? ACCENT : INK }}
          >
            <UnorderedListOutlined />
          </button>
          <button
            type="button"
            aria-label="有序列表"
            onClick={() => onCommand((target) => target.chain().focus().toggleOrderedList().run())}
            style={{ ...TOOL, width: 40, color: editor.isActive('orderedList') ? ACCENT : INK }}
          >
            <OrderedListOutlined />
          </button>
          <button
            type="button"
            aria-label="代码块"
            onClick={() => onCommand((target) => target.chain().focus().toggleCodeBlock().run())}
            style={{ ...TOOL, width: 44, color: editor.isActive('codeBlock') ? ACCENT : INK }}
          >
            <CodeOutlined />
          </button>
          <button
            type="button"
            aria-label="插入图片"
            onClick={() => {
              onCommand((target) => target.chain().focus().run())
              onInsertImage()
            }}
            style={TOOL}
          >
            <PictureOutlined />
          </button>
        </div>
      </div>

      <AnchoredPicker state={picker} onClose={() => setPicker(null)} />

      {palette ? (
        <ColorSheet
          title={palette.title}
          colors={palette.colors}
          onPick={(color) => {
            onCommand((target) => palette.apply(target, color))
            setPalette(null)
          }}
          onClose={() => setPalette(null)}
        />
      ) : null}
    </>
  )
}

interface SheetProps {
  title: string
  colors: string[]
  onPick: (color: string) => void
  onClose: () => void
}

/** 颜色面板：底部弹出，点遮罩关闭。抽屉里有 transform，所以挂在页面根上。 */
function ColorSheet({ title, colors, onPick, onClose }: SheetProps) {
  return (
    <>
      <div onClick={onClose} style={MASK} />
      <div style={SHEET}>
        <div style={SHEET_HEADER}>
          <span>{title}</span>
          <button type="button" style={DONE} onClick={onClose}>
            取消
          </button>
        </div>
        <div style={SWATCH_ROW}>
          {colors.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              onClick={() => onPick(color)}
              style={{
                ...SWATCH,
                background: color,
              }}
            />
          ))}
        </div>
      </div>
    </>
  )
}

const INK = '#3f3a33'
const ACCENT = '#b08a5a'

const BAR = {
  position: 'fixed' as const,
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 30,
  background: '#fbfaf7',
  borderTop: '1px solid #ddd6c8',
  padding: '6px 8px 8px',
  boxShadow: '0 -2px 10px rgba(0,0,0,0.06)',
} as const

const ROW = {
  display: 'flex',
  alignItems: 'center',
  overflowX: 'auto' as const,
  paddingBottom: 4,
} as const

const TOOL = {
  width: 42,
  minHeight: 40,
  marginRight: 6,
  padding: '0 8px',
  borderRadius: 8,
  border: '1px solid #e2dbcd',
  background: '#fff',
  color: INK,
  fontSize: 14,
  fontWeight: 600,
  whiteSpace: 'nowrap' as const,
  flexShrink: 0,
} as const

const TRIGGER = {
  minHeight: 40,
  marginRight: 6,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid #e2dbcd',
  background: '#fff',
  color: INK,
  fontSize: 13,
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  whiteSpace: 'nowrap' as const,
} as const

const MASK = {
  position: 'fixed' as const,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 40,
  background: 'rgba(28,24,19,0.34)',
} as const

const SHEET = {
  position: 'fixed' as const,
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 41,
  background: '#fbfaf7',
  borderTopLeftRadius: 16,
  borderTopRightRadius: 16,
  padding: '12px 14px 18px',
} as const

const SHEET_HEADER = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  fontSize: 15,
  fontWeight: 700,
  color: INK,
  paddingBottom: 10,
} as const

const DONE = {
  minHeight: 36,
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #c9c0ae',
  background: '#fff',
  color: INK,
  fontSize: 13,
  fontWeight: 600,
} as const

const SWATCH_ROW = {
  display: 'flex',
  flexWrap: 'wrap' as const,
} as const

const SWATCH = {
  width: 44,
  height: 44,
  marginRight: 10,
  marginBottom: 10,
  borderRadius: 8,
  border: '1px solid rgba(0,0,0,0.12)',
} as const
