import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { FileHandler } from '@tiptap/extension-file-handler'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { ReactNodeViewRenderer } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { StyledText } from './styledText'
import { Highlight } from './highlight'
import { BlockMathMarkdown, InlineMathMarkdown } from './math'
import { SearchHighlight } from './searchHighlight'
import { CodeHighlight, codeLowlight } from './codeBlock'
import { createCodeBlockView } from './CodeBlockView'
import { NotebookImage, type ImageMenuPayload } from './notebookImage'
import { LinkClick } from './linkClick'
import { InlineCode } from './inlineCode'
import { UrlLinks } from './urlLink'
import { isImageFile } from '../core/images'

const lowlight = codeLowlight

export interface EditorImageHooks {
  resolveImageSrc?: (src: string) => string
  /** 粘贴/拖拽进入编辑器的图片，交给上层写入 .img 后再插入。 */
  onImageFiles?: (files: File[], position: number | undefined, editor: Editor) => void
  onImageContextMenu?: (payload: ImageMenuPayload) => void
  onImageDoubleClick?: (payload: ImageMenuPayload) => void
  /** 移动端：代码块头部改用原生控件（antd 的样式在 Chrome 77 上不生效）。 */
  mobile?: boolean
}

/**
 * 原型用扩展集。
 * 正式版按 docs/desktop-design.md 再拆成 packages/editor。
 */
export function createExtensions(hooks: EditorImageHooks = {}) {
  return [
    StarterKit.configure({
      // 用 CodeBlockLowlight 替代 StarterKit 的纯代码块
      codeBlock: false,
      // 行内代码改用 InlineCode 节点（有边界、可放占位框），不再用 code mark
      code: false,
      // 链接：关闭自动链接/粘贴链接（会把中文尾巴吞进 href 并改写正文），
      // 点击行为交给 LinkClick（Ctrl+点击用系统浏览器打开）
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
      },
    }),
    StyledText,
    Highlight,
    InlineMathMarkdown.configure({
      katexOptions: { throwOnError: false, displayMode: false },
    }),
    BlockMathMarkdown.configure({
      katexOptions: { throwOnError: false, displayMode: true },
    }),
    SearchHighlight,
    Markdown.configure({
      markedOptions: { gfm: true },
    } as never),
    NotebookImage.configure({
      inline: false,
      allowBase64: true,
      resolveSrc: hooks.resolveImageSrc,
      onContextMenu: hooks.onImageContextMenu,
      onDoubleClick: hooks.onImageDoubleClick,
    }),
    FileHandler.configure({
      consumePasteEvent: true,
      onPaste: (editor, files) => {
        const images = files.filter(isImageFile)
        if (images.length > 0) {
          hooks.onImageFiles?.(images, editor.state.selection.from, editor)
        }
      },
      onDrop: (editor, files, pos) => {
        const images = files.filter(isImageFile)
        if (images.length > 0) {
          hooks.onImageFiles?.(images, pos, editor)
        }
      },
    }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    CodeBlockLowlight.extend({
      addNodeView() {
        return ReactNodeViewRenderer(createCodeBlockView(Boolean(hooks.mobile)))
      },
    }).configure({ lowlight }),
    CodeHighlight,
    InlineCode,
    LinkClick,
    UrlLinks,
  ]
}
