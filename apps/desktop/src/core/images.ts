import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from './notebook'

export interface SavedImage {
  /** 相对当前笔记文件的 Markdown 路径，例如 ../../.img/2026/20261129101421.png */
  path: string
  /** 相对笔记区根目录的路径，例如 .img/2026/20261129101421.png */
  workspacePath: string
  /** 图片内容 SHA-256，图片索引里的 id */
  id: string
  filename: string
}

export interface RenamedImage extends SavedImage {
  filename: string
  references: Array<{
    note: string
    oldLink: string
    newLink: string
  }>
}

const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
}

export const IMAGE_MIME_TYPES = Object.keys(IMAGE_MIME_EXTENSIONS)

/** 精确到秒的本地时间戳，例如 20261129101421。 */
export function imageTimestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

export function isImageFile(file: File): boolean {
  if (file.type.toLowerCase().startsWith('image/')) return true
  return /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name ?? '')
}

export function imageExtensionForFile(file: File): string {
  const fromMime = IMAGE_MIME_EXTENSIONS[file.type.toLowerCase()]
  if (fromMime) return fromMime
  const match = /\.([a-z0-9]+)$/i.exec(file.name ?? '')
  return match?.[1]?.toLowerCase() ?? 'png'
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

/** 把剪贴板/拖拽得到的图片写入笔记区 .img/YYYY/<秒级时间戳>.<ext>。 */
export async function saveNotebookImage(
  root: string,
  notePath: string,
  file: File,
): Promise<SavedImage> {
  const data = await blobToBase64(file)
  return invoke<SavedImage>('save_notebook_image', {
    root,
    notePath,
    stamp: imageTimestamp(),
    extension: imageExtensionForFile(file),
    data,
  })
}

/** 工具栏「插入图片」：走系统文件对话框，文件始终复制进 .img。 */
export async function pickNotebookImage(
  root: string,
  notePath: string,
): Promise<SavedImage | null> {
  return invoke<SavedImage | null>('pick_notebook_image', {
    root,
    notePath,
    stamp: imageTimestamp(),
  })
}

/** MainActivity 注入的 JS 桥：打开系统图库。 */
interface GalleryBridge {
  openGallery: (id: string) => void
}

function galleryBridge(): GalleryBridge | null {
  const candidate = (window as unknown as { mdynoteAndroid?: Partial<GalleryBridge> }).mdynoteAndroid
  if (candidate && typeof candidate.openGallery === 'function') return candidate as GalleryBridge
  return null
}

/** 调系统图库（ACTION_PICK + MediaStore），返回选中的 content:// URI；取消返回 null。 */
function pickGalleryImageUriAndroid(bridge: GalleryBridge): Promise<string | null> {
  return new Promise((resolve) => {
    const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    const holder = window as unknown as {
      __mdynoteGalleryResult?: (callbackId: string, uri: string | null) => void
    }
    const finish = (uri: string | null) => {
      if (holder.__mdynoteGalleryResult === onResult) delete holder.__mdynoteGalleryResult
      window.clearTimeout(timer)
      resolve(uri)
    }
    const onResult = (callbackId: string, uri: string | null) => {
      if (callbackId !== id) return
      finish(uri)
    }
    // 用户可能一直不选就退出去，给个兜底超时
    const timer = window.setTimeout(() => finish(null), 10 * 60 * 1000)
    holder.__mdynoteGalleryResult = onResult
    bridge.openGallery(id)
  })
}

/**
 * Android 专用：插入图片。
 * 优先打开系统「图库」（MainActivity 发的 ACTION_PICK，结果经 JS 桥返回）；
 * 桥不在（旧包/非 Android）才退回 SAF（桌面端的 rfd 对话框在 Android 上是空垫片）。
 */
export async function pickNotebookImageAndroid(
  root: string,
  notePath: string,
): Promise<SavedImage | null> {
  const bridge = galleryBridge()
  if (bridge) {
    const uri = await pickGalleryImageUriAndroid(bridge)
    if (!uri) return null
    return invoke<SavedImage | null>('save_notebook_image_from_uri_android', {
      root,
      notePath,
      stamp: imageTimestamp(),
      uri,
    })
  }
  return invoke<SavedImage | null>('pick_notebook_image_android', {
    root,
    notePath,
    stamp: imageTimestamp(),
  })
}

/** 右键「复制」：把 .img 里的图片写进系统剪贴板。 */
export async function copyNotebookImage(
  root: string,
  notePath: string,
  src: string,
): Promise<void> {
  await invoke('copy_notebook_image', { root, notePath, src })
}

/** 右键「重命名」：改真实文件名，返回新的 Markdown 相对路径。 */
export async function renameNotebookImage(
  root: string,
  notePath: string,
  src: string,
  newName: string,
): Promise<RenamedImage> {
  return invoke<RenamedImage>('rename_notebook_image', {
    root,
    notePath,
    src,
    newName,
  })
}

function decodeImageLink(link: string): string {
  try {
    return decodeURIComponent(link)
  } catch {
    return link
  }
}

function encodeImageLink(path: string): string {
  let encoded = ''
  for (const value of path) {
    if ((value.codePointAt(0) ?? 0) > 127) {
      encoded += value
    } else if (/[A-Za-z0-9/._~-]/.test(value)) {
      encoded += value
    } else {
      encoded += `%${value.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
    }
  }
  return encoded
}

/** 重命名后同步其他笔记的内存缓存；只替换这个图片的链接，不动其他内容。 */
export function replaceImageLinkInMarkdown(
  text: string,
  oldLink: string,
  newLink: string,
): string {
  if (!oldLink || oldLink === newLink) return text
  const oldRaw = decodeImageLink(oldLink)
  const newRaw = decodeImageLink(newLink)
  const variants: Array<[string, string]> = [[oldLink, newLink]]
  if (oldRaw !== oldLink) variants.push([oldRaw, newRaw])
  const encodedOld = encodeImageLink(oldRaw)
  if (!variants.some(([old]) => old === encodedOld)) {
    variants.push([encodedOld, newLink])
  }
  let result = text
  for (const [old, next] of variants) {
    if (old && old !== next) result = result.split(old).join(next)
  }
  return result
}

/** 保存笔记时更新图片索引里的引用列表；只读写配置，不扫描笔记区。 */
export async function updateImageReferences(
  root: string,
  notePath: string,
  srcs: string[],
): Promise<void> {
  await invoke('update_image_references', { root, notePath, srcs })
}

/** 从 Markdown 图片 src 里取文件名（不含扩展名）和扩展名。 */
export function imageNameFromSrc(src: string): { name: string; ext: string } {
  const clean = src.split('#')[0].split('?')[0]
  const encoded = clean.split('/').pop() ?? ''
  let decoded = encoded
  try {
    decoded = decodeURIComponent(encoded)
  } catch {
    // 不是合法 URL 编码时按原样处理。
  }
  const dot = decoded.lastIndexOf('.')
  if (dot <= 0) return { name: decoded, ext: '' }
  return { name: decoded.slice(0, dot), ext: decoded.slice(dot + 1) }
}

/** 浏览器原型没有笔记区磁盘，退化为 data URL。 */
export function pickImageFileInBrowser(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
}

/**
 * 把 Markdown 里的图片路径解析成磁盘绝对路径。
 * 支持 `a/b/note.md` 里的 `../../.img/...`，也支持绝对路径和带空格/中文的路径。
 * 返回 null 表示这是远程/data URL 等不需要本地解析的地址。
 */
export function notebookImagePath(
  root: string,
  notePath: string,
  src: string,
): string | null {
  if (!root || !notePath || !src) return null
  if (/^[A-Za-z]:[\\/]/.test(src)) return src.replace(/\\/g, '/')
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return null
  if (src.startsWith('/')) return src

  const clean = src.split('#')[0].split('?')[0]
  if (!clean) return null
  let decoded = clean
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    // 不是合法 URL 编码时按原样处理。
  }

  const noteDir = notePath.replace(/\\/g, '/').split('/').slice(0, -1)
  const normalized: string[] = []
  for (const part of [...noteDir, ...decoded.replace(/\\/g, '/').split('/')]) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (normalized.length === 0) return null
      normalized.pop()
      continue
    }
    normalized.push(part)
  }
  if (normalized.length === 0) return null
  const rootPath = root.replace(/\\/g, '/').replace(/\/+$/, '')
  return `${rootPath}/${normalized.join('/')}`
}

/** 编辑器渲染时把相对路径换成 Tauri asset URL；保存 Markdown 时仍用原始相对路径。 */
/**
 * Android 上的笔记区根是一个 FsUri 的 JSON（形如 {"uri":"content://…",…}），
 * 桌面端则是普通路径。用这个形状差异做运行时判别，不需要额外的平台插件。
 */
export function isUriRoot(root: string): boolean {
  return root.trimStart().startsWith('{')
}

/**
 * 把「根 + 当前笔记 + 图片 src」编码进自定义协议 URL。
 *
 * 路径归一化（../../.img/x.png、百分号编码、绝对路径）全部留在 Rust 端做，
 * 前端只负责拼 URL——否则同一套规则要在两边各维护一份，迟早不一致。
 */
export function uriImageUrl(root: string, notePath: string, src: string): string {
  if (/^(https?:|data:|blob:)/i.test(src)) return src
  const payload = JSON.stringify({ r: root, n: notePath, s: src })
  const bytes = new TextEncoder().encode(payload)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const base64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return convertFileSrc(base64, 'mdimg')
}

export function resolveNotebookImage(
  src: string,
  root: string,
  notePath: string,
): string {
  if (!src || !root || !notePath) return src
  if (!isTauriRuntime()) return src
  // Android：根是 SAF URI，没有可用绝对路径，走自定义协议
  if (isUriRoot(root)) return uriImageUrl(root, notePath, src)
  const absolute = notebookImagePath(root, notePath, src)
  return absolute ? convertFileSrc(absolute) : src
}
