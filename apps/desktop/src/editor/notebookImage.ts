import { Image, type ImageOptions } from '@tiptap/extension-image'
import { imageNameFromSrc } from '../core/images'

export interface ImageMenuPayload {
  src: string
  pos: number
  event: MouseEvent
}

export interface NotebookImageOptions extends ImageOptions {
  /** 渲染用：把 Markdown 里的相对路径解析成可加载的 URL。 */
  resolveSrc?: (src: string) => string
  onContextMenu?: (payload: ImageMenuPayload) => void
  onDoubleClick?: (payload: ImageMenuPayload) => void
}

function displayName(src: string, alt: unknown): string {
  if (!src || /^(?:data:|blob:)/i.test(src)) {
    return typeof alt === 'string' && alt ? alt : '图片'
  }
  const name = imageNameFromSrc(src)
  if (name.name) {
    return name.ext ? `${name.name}.${name.ext}` : name.name
  }
  return typeof alt === 'string' && alt ? alt : '图片'
}

/**
 * 在官方 Image 扩展上只改编辑态渲染：节点 attrs.src 始终保存 Markdown 相对路径，
 * 写盘后仍然是 `../../.img/...`；显示时通过 NodeView 换成 Tauri asset URL，
 * 这样复制图片节点时剪贴板 HTML 里也仍是相对路径，不会把 asset URL 写回 Markdown。
 */
export const NotebookImage = Image.extend<NotebookImageOptions>({
  addOptions() {
    return {
      ...(this.parent?.() as ImageOptions),
      resolveSrc: undefined,
      onContextMenu: undefined,
      onDoubleClick: undefined,
    }
  },

  addNodeView() {
    return ({ node, getPos }) => {
      const dom = document.createElement('span')
      dom.className = 'image-node'
      const img = document.createElement('img')
      const filename = document.createElement('span')
      filename.className = 'image-node-filename'
      filename.setAttribute('aria-hidden', 'true')
      dom.append(img, filename)
      let currentNode = node

      const apply = (attrs: Record<string, unknown>) => {
        const src = typeof attrs.src === 'string' ? attrs.src : ''
        const resolved = src ? (this.options.resolveSrc?.(src) ?? src) : src
        img.setAttribute('src', resolved)
        img.setAttribute('alt', typeof attrs.alt === 'string' ? attrs.alt : '')
        if (typeof attrs.title === 'string' && attrs.title) {
          img.setAttribute('title', attrs.title)
        } else {
          img.removeAttribute('title')
        }
        if (attrs.width != null) img.setAttribute('width', String(attrs.width))
        else img.removeAttribute('width')
        if (attrs.height != null) img.setAttribute('height', String(attrs.height))
        else img.removeAttribute('height')
        const name = displayName(src, attrs.alt)
        filename.textContent = name
        dom.setAttribute('data-filename', name)
        dom.setAttribute('aria-label', name)
      }

      const payload = (event: MouseEvent): ImageMenuPayload | null => {
        const src =
          typeof currentNode.attrs.src === 'string' ? currentNode.attrs.src : ''
        const pos = typeof getPos === 'function' ? getPos() : undefined
        if (!src || typeof pos !== 'number') return null
        return { src, pos, event }
      }

      // 图片右键改用应用自己的菜单，阻止 WebView2 原生菜单。
      dom.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const value = payload(event)
        if (value) this.options.onContextMenu?.(value)
      })

      // 双击复用图片预览（原来在 WebView2 原生菜单里）。
      dom.addEventListener('dblclick', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const value = payload(event)
        if (value) this.options.onDoubleClick?.(value)
      })

      apply(node.attrs)
      return {
        dom,
        update: (updated) => {
          if (updated.type !== this.type) return false
          currentNode = updated
          apply(updated.attrs)
          return true
        },
      }
    }
  },
})
