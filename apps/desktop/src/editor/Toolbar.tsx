import { useEffect, useReducer } from 'react'
import { Button, Divider, Select, Tooltip } from 'antd'
import {
  BoldOutlined,
  ClearOutlined,
  CodeOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  PictureOutlined,
  RedoOutlined,
  SnippetsOutlined,
  StrikethroughOutlined,
  UndoOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import type { Editor } from '@tiptap/core'
import { colorToTone } from './highlight'
import { ColorSplitControl } from './ColorSplitControl'
import { TablePicker } from './TablePicker'
import type { AppSettings } from '../core/settings'

const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px']

interface ToolbarProps {
  editor: Editor
  settings: AppSettings
  onDefaultsChange: (patch: Partial<AppSettings>) => void
  onInsertMath: (kind: 'inline' | 'block') => void
  onInsertImage: () => void
  onInsertTemplate: () => void
}

export function Toolbar({
  editor,
  settings,
  onDefaultsChange,
  onInsertMath,
  onInsertImage,
  onInsertTemplate,
}: ToolbarProps) {
  const [, force] = useReducer((x: number) => x + 1, 0)

  useEffect(() => {
    let frame = 0
    // 工具栏只关心「激活态」，一帧合并一次重渲染就够了。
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

  const applyStyle = (patch: { color?: string | null; fontSize?: string | null }) => {
    const next = {
      color: styleAttrs.color ?? null,
      fontSize: styleAttrs.fontSize ?? null,
      ...patch,
    }
    if (!next.color && !next.fontSize) {
      editor.chain().focus().unsetStyledText().run()
    } else {
      editor.chain().focus().setStyledText(next).run()
    }
  }

  const applyHighlight = (hex: string) => {
    const tone = colorToTone(hex)
    if (tone) {
      editor.chain().focus().setHighlight({ tone, color: null }).run()
    } else {
      editor.chain().focus().setHighlight({ tone: null, color: hex }).run()
    }
  }

  const demo = new URLSearchParams(window.location.search)
  const demoColorOpen = demo.get('color') === '1'
  const demoTableOpen = demo.get('tablepicker') === '1'

  const headingLevel = [1, 2, 3, 4, 5, 6].find((level) =>
    editor.isActive('heading', { level }),
  )
  const blockValue = headingLevel ? String(headingLevel) : 'p'

  return (
    <div className="toolbar">
      <div className="toolbar-group">
        <Tooltip title="撤销">
          <Button
            size="small"
            type="text"
            icon={<UndoOutlined />}
            disabled={!editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
          />
        </Tooltip>
        <Tooltip title="重做">
          <Button
            size="small"
            type="text"
            icon={<RedoOutlined />}
            disabled={!editor.can().redo()}
            onClick={() => editor.chain().focus().redo().run()}
          />
        </Tooltip>
      </div>

      <Divider orientation="vertical" />

      <div className="toolbar-group">
        <Tooltip title="插入模板（追加到正文末尾）">
          <Button
            size="small"
            type="text"
            icon={<SnippetsOutlined />}
            title="插入模板"
            onClick={onInsertTemplate}
          />
        </Tooltip>
        <Select
          size="small"
          value={blockValue}
          style={{ width: 92 }}
          options={[
            { value: 'p', label: '正文' },
            ...[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `标题 ${n}` })),
          ]}
          onChange={(value) => {
            if (value === 'p') {
              editor.chain().focus().setParagraph().run()
            } else {
              editor
                .chain()
                .focus()
                .toggleHeading({ level: Number(value) as 1 | 2 | 3 | 4 | 5 | 6 })
                .run()
            }
          }}
        />
        <Select
          size="small"
          placeholder="字号"
          value={styleAttrs.fontSize ?? 'default'}
          style={{ width: 100 }}
          options={[
            { value: 'default', label: '默认字号' },
            ...FONT_SIZES.map((size) => ({ value: size, label: size })),
          ]}
          onChange={(value) => applyStyle({ fontSize: value === 'default' ? null : value })}
        />
        <span className="picker-label">字色</span>
        <ColorSplitControl
          label="字色"
          defaultOpen={demoColorOpen}
          value={settings.defaultTextColor}
          palette={settings.textPalette}
          onApply={() => applyStyle({ color: settings.defaultTextColor })}
          onCommit={(color) => {
            applyStyle({ color })
            onDefaultsChange({ defaultTextColor: color })
          }}
        />
        <span className="picker-label">高亮</span>
        <ColorSplitControl
          label="高亮"
          value={settings.defaultHighlightColor}
          palette={settings.highlightPalette}
          onApply={() => applyHighlight(settings.defaultHighlightColor)}
          onCommit={(color) => {
            applyHighlight(color)
            onDefaultsChange({ defaultHighlightColor: color })
          }}
        />
      </div>

      <Divider orientation="vertical" />

      <div className="toolbar-group">
        <Tooltip title="加粗 Ctrl+B">
          <Button
            size="small"
            type={editor.isActive('bold') ? 'primary' : 'text'}
            icon={<BoldOutlined />}
            onClick={() => editor.chain().focus().toggleBold().run()}
          />
        </Tooltip>
        <Tooltip title="斜体 Ctrl+I">
          <Button
            size="small"
            type={editor.isActive('italic') ? 'primary' : 'text'}
            icon={<ItalicOutlined />}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          />
        </Tooltip>
        <Tooltip title="删除线">
          <Button
            size="small"
            type={editor.isActive('strike') ? 'primary' : 'text'}
            icon={<StrikethroughOutlined />}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          />
        </Tooltip>
        <Tooltip title="无序列表">
          <Button
            size="small"
            type={editor.isActive('bulletList') ? 'primary' : 'text'}
            icon={<UnorderedListOutlined />}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          />
        </Tooltip>
        <Tooltip title="有序列表">
          <Button
            size="small"
            type={editor.isActive('orderedList') ? 'primary' : 'text'}
            icon={<OrderedListOutlined />}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          />
        </Tooltip>
        <Tooltip title="引用">
          <Button
            size="small"
            type={editor.isActive('blockquote') ? 'primary' : 'text'}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            ❝
          </Button>
        </Tooltip>
        <Tooltip title="代码块">
          <Button
            size="small"
            type={editor.isActive('codeBlock') ? 'primary' : 'text'}
            icon={<CodeOutlined />}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          />
        </Tooltip>
        <Tooltip title="行内代码">
          <Button
            size="small"
            type={editor.isActive('inlineCode') ? 'primary' : 'text'}
            onClick={() => editor.chain().focus().toggleInlineCode().run()}
          >
            <span className="inline-code-symbol">&lt;&gt;</span>
          </Button>
        </Tooltip>
        <Tooltip title="插入图片">
          <Button
            size="small"
            type="text"
            icon={<PictureOutlined />}
            onClick={onInsertImage}
          />
        </Tooltip>
        <TablePicker editor={editor} defaultOpen={demoTableOpen} />
        <Button
          size="small"
          type="text"
          title="插入行内公式"
          onClick={() => onInsertMath('inline')}
        >
          <span className="formula-symbol">∑</span>
        </Button>
        <Tooltip title="清除格式">
          <Button
            size="small"
            type="text"
            icon={<ClearOutlined />}
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          />
        </Tooltip>
      </div>

    </div>
  )
}
