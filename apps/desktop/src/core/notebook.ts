import { invoke } from '@tauri-apps/api/core'

export interface NotebookEntry {
  path: string
  name: string
  title: string
  kind: 'folder' | 'note' | 'file'
  id?: string | null
  /** Markdown frontmatter 里的 modified；旧笔记可能没有。 */
  headerModified?: string | null
  created: number
  modified: number
}

export interface NotebookData {
  root: string
  name: string
  entries: NotebookEntry[]
  /** 单独收集，避免把同步副本当成普通笔记分配 ID。 */
  syncConflicts?: string[]
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function pickFolder(): Promise<string | null> {
  return invoke<string | null>('pick_folder')
}

export async function openNotebook(): Promise<NotebookData | null> {
  return invoke<NotebookData | null>('open_notebook')
}

export async function createNotebook(parent: string, name: string): Promise<NotebookData> {
  return invoke<NotebookData>('create_notebook', { parent, name })
}

export async function scanNotebook(root: string): Promise<NotebookData> {
  return invoke<NotebookData>('scan_notebook', { root })
}

export async function readNote(root: string, path: string): Promise<string> {
  return invoke<string>('read_note', { root, path })
}

/** 笔记文件的修改时间（毫秒），保存前用来检测是否被外部修改过。 */
export async function readNoteModified(root: string, path: string): Promise<number> {
  return invoke<number>('note_modified', { root, path })
}

/** 笔记文件内容的 SHA-256，用来确认 mtime 变化是否真的改了内容。 */
export async function readNoteHash(root: string, path: string): Promise<string> {
  return invoke<string>('note_hash', { root, path })
}

/** 将写入内容按行尾归一化后算 SHA-256；用于判断内容版本是否真的变化。 */
export async function hashNoteText(content: string): Promise<string> {
  return invoke<string>('note_hash_text', { content })
}

export async function writeNote(root: string, path: string, content: string): Promise<boolean> {
  return invoke<boolean>('write_note', { root, path, content })
}

export async function createNoteFile(
  root: string,
  parent: string,
  name: string,
): Promise<NotebookEntry> {
  return invoke<NotebookEntry>('create_note', { root, parent, name })
}

export async function createNoteFolder(
  root: string,
  parent: string,
  name: string,
): Promise<NotebookEntry> {
  return invoke<NotebookEntry>('create_folder', { root, parent, name })
}

export async function revealNotebookPath(root: string, path: string): Promise<void> {
  await invoke('reveal_path', { root, path })
}

export async function renameNotebookEntry(
  root: string,
  path: string,
  name: string,
): Promise<NotebookEntry> {
  return invoke<NotebookEntry>('rename_entry', { root, path, name })
}

export interface MovedNoteLink {
  /** 移动前笔记里的图片链接。 */
  old: string
  /** 移动后应使用的相对链接。 */
  new: string
  /** 图片相对笔记区根目录的路径。 */
  workspace: string
}

export interface MovedNoteEntry {
  entry: NotebookEntry
  links: MovedNoteLink[]
}

export async function moveNotebookEntry(
  root: string,
  path: string,
  targetFolder: string,
): Promise<MovedNoteEntry> {
  return invoke<MovedNoteEntry>('move_entry', { root, path, targetFolder })
}

export interface MovedFolderNote {
  oldPath: string
  newPath: string
  links: MovedNoteLink[]
}

export interface MovedFolderEntry {
  entry: NotebookEntry
  notes: MovedFolderNote[]
}

export async function moveNotebookFolder(
  root: string,
  path: string,
  targetFolder: string,
): Promise<MovedFolderEntry> {
  return invoke<MovedFolderEntry>('move_folder', { root, path, targetFolder })
}

export async function deleteNotebookEntry(root: string, path: string): Promise<void> {
  await invoke('delete_entry', { root, path })
}

export async function readWorkspaceFile(root: string, path: string): Promise<string> {
  return invoke<string>('read_workspace_file', { root, path })
}

/** 列出笔记区某个子目录里的文件（只返回文件名，不递归）。 */
export async function listWorkspaceFiles(root: string, dir: string): Promise<string[]> {
  return invoke<string[]>('list_workspace_files', { root, dir })
}

export async function writeWorkspaceFile(
  root: string,
  path: string,
  content: string,
): Promise<void> {
  await invoke('write_workspace_file', { root, path, content })
}

/** 关闭客户端：先由前端保存 ui-state，再让 Rust 直接退出进程。 */
export async function exitApp(): Promise<void> {
  await invoke('exit_app')
}

/** 删除所有文件夹里的 .mdynote-id，返回删除数量。 */
export async function removeFolderIds(root: string): Promise<number> {
  return invoke<number>('remove_folder_ids', { root })
}

export interface NotePathMove {
  oldPath: string
  newPath: string
}

/** 登记要监听的外部文件（独立打开的文件标签），内容变化会单独通知。 */
export async function setExternalWatchFiles(paths: string[]): Promise<void> {
  await invoke('set_external_watch_files', { paths })
}

/** 开始监听当前 Windows 笔记区的路径和内容变化。 */
export async function startNotebookWatch(root: string): Promise<void> {
  await invoke('start_notebook_watch', { root })
}

export async function stopNotebookWatch(): Promise<void> {
  await invoke('stop_notebook_watch')
}

/** 路径变化后同步图片链接和 images.json；不对应旧路径的笔记传空数组。 */
export async function applyNotePathMoves(
  root: string,
  moves: NotePathMove[],
): Promise<void> {
  await invoke('apply_note_path_moves', { root, moves })
}
