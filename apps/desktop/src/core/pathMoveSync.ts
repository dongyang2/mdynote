/**
 * 外部改名 / 移动（文件管理器、Syncthing 等）之后的图片链接修复。
 *
 * 桌面端由 Rust 的 `apply_note_path_moves` 做（真实路径 fs）；
 * 安卓的根是 SAF URI，所以这里用 `readNote / writeNote`（两端都走同一个命令）
 * 把逻辑复刻成 TS：路径换算、索引读写全部复用 `core/imageIndex.ts`。
 * 旧→新路径由 `core/pathMoves.ts` 的 `computeStablePathMoves`（按稳定 ID）算出。
 */
import { updateMetaIfChanged, type NotebookMeta } from './meta'
import { readNote, writeNote } from './notebook'
import {
  imageRelativePath,
  loadImageIndex,
  remapImageNotePaths,
  saveImageIndex,
  touchImageIndexUpdate,
  workspaceImagePath,
} from './imageIndex'

/** Markdown 里的图片地址（`![alt](src "title")` 只取 src；`<src>` 也认）。 */
export function markdownImageSources(content: string): string[] {
  const sources: string[] = []
  let index = 0
  while (index + 1 < content.length) {
    if (content[index] !== '!' || content[index + 1] !== '[') {
      index += 1
      continue
    }
    let cursor = index + 2
    let altEnd = -1
    while (cursor < content.length) {
      if (content[cursor] === '\\') {
        cursor += 2
        continue
      }
      if (content[cursor] === ']') {
        altEnd = cursor
        break
      }
      cursor += 1
    }
    if (altEnd < 0) break
    if (altEnd + 1 >= content.length || content[altEnd + 1] !== '(') {
      index = altEnd + 1
      continue
    }
    const start = altEnd + 2
    const close = content.indexOf(')', start)
    if (close < 0) break
    const destination = content.slice(start, close).trim()
    const first = destination.split(/\s+/)[0] ?? ''
    const src = first.replace(/^<|>$/g, '')
    if (src) sources.push(src)
    index = close + 1
  }
  return sources
}

export interface NoteLinkChange {
  old: string
  new: string
  workspace: string
}

export interface NoteMoveSync {
  oldPath: string
  newPath: string
  links: NoteLinkChange[]
  /** 真的改写了笔记内容（至少一条链接变了） */
  rewritten: boolean
}

/**
 * 外部移动后：读被移动笔记（已在新路径），把里面的本地图片链接改成新相对路径。
 * 只改解析得到笔记区内的图片，远程 / 绝对路径原样保留（和 Rust 版一致）。
 */
export async function rewriteMovedNoteLinks(
  root: string,
  noteMoves: Array<[string, string]>,
): Promise<NoteMoveSync[]> {
  const results: NoteMoveSync[] = []
  for (const [oldPath, newPath] of noteMoves) {
    if (oldPath === newPath) continue
    let content: string
    try {
      content = await readNote(root, newPath)
    } catch {
      continue
    }
    const links: NoteLinkChange[] = []
    for (const src of markdownImageSources(content)) {
      if (links.some((link) => link.old === src)) continue
      const workspace = workspaceImagePath(oldPath, src)
      if (!workspace) continue
      const newLink = imageRelativePath(newPath, workspace)
      if (!newLink) continue
      links.push({ old: src, new: newLink, workspace })
    }
    // 长链接先换，避免 `a.png` 把 `a.png2` 改坏
    const ordered = links
      .filter((link) => link.old !== link.new)
      .sort((left, right) => right.old.length - left.old.length)
    let rewritten = false
    for (const link of ordered) {
      if (content.includes(link.old)) {
        content = content.split(link.old).join(link.new)
        rewritten = true
      }
    }
    if (rewritten) {
      try {
        await writeNote(root, newPath, content)
      } catch {
        // 写不进去就不算改过，索引也别动这条
        continue
      }
    }
    results.push({ oldPath, newPath, links, rewritten })
  }
  return results
}

/** 把 meta 里的旧路径同步成新路径（和外部移动一起用；合并时按 id 也会更新，这是兜底）。 */
export function remapMetaNotePaths(meta: NotebookMeta, moves: Array<[string, string]>): NotebookMeta {
  const remap = (path: string): string => {
    for (const [from, to] of moves) {
      if (path === from) return to
      if (path.startsWith(`${from}/`)) return to + path.slice(from.length)
    }
    return path
  }
  return updateMetaIfChanged(meta, {
    version: 1,
    update: meta.update,
    folders: meta.folders.map((entry) => ({ ...entry, path: remap(entry.path) })),
    notes: meta.notes.map((entry) => ({ ...entry, path: remap(entry.path) })),
  })
}

export interface LinkRepair {
  note: string
  before: string
  after: string
}

/**
 * 同步进来的笔记，链接和图片实际位置对不上时修一下：
 * 链接解析出的笔记区路径既不在扫描结果里、也不在 images.json 里，
 * 但 images.json 里有一个**同名**图片记录 → 把链接改成指向它的相对路径。
 * 找不到唯一同名图片就不动（宁可不动，别改错）。
 */
export async function repairMismatchedImageLinks(
  root: string,
  entryPaths: Set<string>,
  opts: { maxNotes?: number; skip?: Set<string> } = {},
): Promise<LinkRepair[]> {
  const index = await loadImageIndex(root)
  if (index.images.length === 0) return []
  const knownPaths = new Set(index.images.map((record) => record.path))
  const byFilename = new Map<string, string[]>()
  for (const record of index.images) {
    const name = record.filename || record.path.split('/').pop() || ''
    if (!name) continue
    const list = byFilename.get(name)
    if (list) list.push(record.path)
    else byFilename.set(name, [record.path])
  }
  const notes = Array.from(
    new Set(index.images.flatMap((record) => record.references.map((ref) => ref.note))),
  ).slice(0, opts.maxNotes ?? 200)

  const repairs: LinkRepair[] = []
  let indexChanged = false
  for (const note of notes) {
    if (opts.skip?.has(note)) continue
    let content: string
    try {
      content = await readNote(root, note)
    } catch {
      continue
    }
    const sources = markdownImageSources(content)
    if (sources.length === 0) continue
    let rewritten = false
    for (const src of sources) {
      const workspace = workspaceImagePath(note, src)
      if (!workspace) continue
      if (knownPaths.has(workspace) || entryPaths.has(workspace)) continue
      const filename = workspace.split('/').pop() ?? ''
      const candidates = byFilename.get(filename) ?? []
      if (candidates.length !== 1) continue
      const target = candidates[0]
      const after = imageRelativePath(note, target)
      if (!after || after === src) continue
      if (content.includes(src)) {
        content = content.split(src).join(after)
        rewritten = true
      }
      repairs.push({ note, before: src, after })
      // 索引里这条引用也换成新链接
      for (const record of index.images) {
        if (record.path !== target) continue
        const reference = record.references.find((item) => item.note === note)
        if (reference) {
          reference.link = after
          indexChanged = true
        }
      }
    }
    if (rewritten) {
      try {
        await writeNote(root, note, content)
      } catch {
        // 写失败就别记这次修复
        for (let i = repairs.length - 1; i >= 0; i -= 1) {
          if (repairs[i].note === note) repairs.splice(i, 1)
        }
      }
    }
  }
  if (indexChanged) {
    try {
      await saveImageIndex(root, touchImageIndexUpdate(index))
    } catch {
      /* ignore */
    }
  }
  return repairs
}

/** 外部移动总计：改写链接 + 同步 images.json 引用。 */
export async function applyExternalPathMoves(
  root: string,
  moves: Array<[string, string]>,
): Promise<{ notes: NoteMoveSync[]; changed: boolean }> {
  const notes = await rewriteMovedNoteLinks(root, moves)
  for (const result of notes) {
    await remapImageNotePaths(
      root,
      result.oldPath,
      result.newPath,
      result.links.filter((link) => link.old !== link.new).map((link) => ({
        workspace: link.workspace,
        newLink: link.new,
      })),
    )
  }
  return { notes, changed: notes.some((note) => note.rewritten) }
}
