import type { WorkspaceItem } from './mockWorkspace'

/** 相对路径的父目录，根目录返回空串。 */
export function parentFolderOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

/** 笔记路径的祖先目录，按从根到直接父目录的顺序返回，例如 a/b/c.md → ['a', 'a/b']。 */
export function ancestorFolders(path: string): string[] {
  const parts = path.split('/')
  const folders: string[] = []
  for (let index = 1; index < parts.length; index += 1) {
    folders.push(parts.slice(0, index).join('/'))
  }
  return folders
}

/** 重命名输入框的初始值：Markdown 去掉后缀，和文件树显示逻辑一致。 */
export function renameDraftFromPath(path: string): string {
  const name = fileNameOf(path)
  return /\.(?:md|markdown)$/i.test(name)
    ? name.replace(/\.[^.]+$/, '')
    : name
}

/** 相对路径的文件名。 */
export function fileNameOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}

/**
 * 拖拽结束后需要恢复折叠的自动展开目录：放置目录不在该目录或其子目录里时，
 * 把本次拖拽中自动展开的目录收回去。放到目录本身或它的子目录里则保留展开。
 */
export function autoExpandedToCollapse(
  autoExpanded: Iterable<string>,
  dropFolder: string | null,
): string[] {
  const contains = (folder: string) =>
    dropFolder !== null &&
    (dropFolder === folder || dropFolder.startsWith(`${folder}/`))
  return [...autoExpanded].filter((folder) => !contains(folder))
}

/** 拖拽时鼠标悬停的位置：文件夹、笔记（落到它所在目录）或树空白处（根目录）。 */
export type DropHover =
  | { kind: 'root' }
  | { kind: 'folder'; path: string }
  | { kind: 'note'; path: string }

export interface ResolvedNoteDrop {
  /** 目标文件夹的相对路径，'' 表示笔记区根目录。 */
  folder: string
  /** 目标目录与笔记所在目录不同才允许放置。 */
  allowed: boolean
}

/**
 * 把悬停行换算成放置目录。纯字符串运算，拖拽过程中每帧都可调用，
 * 不需要读 DOM 尺寸或遍历整棵树。
 */
export function resolveNoteDrop(
  sourcePath: string,
  hover: DropHover,
): ResolvedNoteDrop {
  const folder =
    hover.kind === 'root'
      ? ''
      : hover.kind === 'folder'
        ? hover.path
        : parentFolderOf(hover.path)
  return { folder, allowed: parentFolderOf(sourcePath) !== folder }
}

/**
 * 展开状态里如果只有子文件夹、没有祖先文件夹，树重建时分支会表现成折叠。
 * 恢复/重命名/移动文件夹时补齐祖先，保证展开状态自洽。
 */
export function withAncestorFolders(keys: string[]): string[] {
  const result = new Set<string>()
  for (const key of keys) {
    for (const ancestor of ancestorFolders(key)) result.add(ancestor)
    result.add(key)
  }
  return [...result]
}

/**
 * 文件夹拖拽：不能移动到自身或自己的子文件夹里，其余规则和笔记一致。
 */
export function resolveMoveDrop(
  sourcePath: string,
  sourceKind: 'note' | 'folder',
  hover: DropHover,
): ResolvedNoteDrop {
  const resolved = resolveNoteDrop(sourcePath, hover)
  if (sourceKind !== 'folder') return resolved
  if (
    resolved.folder === sourcePath ||
    resolved.folder.startsWith(`${sourcePath}/`)
  ) {
    return { folder: resolved.folder, allowed: false }
  }
  return resolved
}

/** 笔记在目标目录里的新路径。 */
export function nextNotePath(sourcePath: string, targetFolder: string): string {
  const name = fileNameOf(sourcePath)
  return targetFolder ? `${targetFolder}/${name}` : name
}

/** 目标路径是否已被其他条目占用（同名冲突）。 */
export function hasPathConflict(
  items: WorkspaceItem[],
  sourcePath: string,
  nextPath: string,
): boolean {
  return items.some((item) => item.path === nextPath && item.path !== sourcePath)
}
