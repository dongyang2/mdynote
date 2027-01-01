//! Windows 文件监听。
//!
//! 两条互不影响的通道：
//! 1. 笔记区根目录（递归）：只关心**路径变化**（新建/删除/改名），发
//!    `notebook-fs-changed {root}` 让前端重扫文件树；内容修改仍由轮询/保存时检查。
//! 2. 外部打开的文件：监听其所在目录（非递归，同一目录只订阅一次），任何变化
//!    （含原地改内容）都发 `external-fs-changed {paths}`，由前端按“磁盘优先”对账。
//!
//! 事件按 500ms 静默防抖合并，最长等待 2s；自己写入只抑制文件树通知，不能吞掉另一窗口的文件变化。
//! `notify` 在 Windows 上由 ReadDirectoryChangesW 驱动，不做轮询。

use notify::{
  event::ModifyKind, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use serde_json::json;
use std::{
  collections::{HashMap, HashSet},
  path::{Component, Path, PathBuf},
  sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc, Mutex,
  },
  thread,
  time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

const DEBOUNCE: Duration = Duration::from_millis(500);
const MAX_WAIT: Duration = Duration::from_secs(2);
const MAX_PATHS: usize = 200;

use crate::desktop_windows::{FILES, MAIN};

#[derive(Clone, Default)]
struct ExternalFiles(HashMap<String, HashSet<PathBuf>>);

impl ExternalFiles {
  fn set(&mut self, label: &str, paths: HashSet<PathBuf>) {
    if paths.is_empty() {
      self.0.remove(label);
    } else {
      self.0.insert(label.into(), paths);
    }
  }

  fn merged(&self) -> HashSet<PathBuf> {
    self.0.values().flatten().cloned().collect()
  }
}

type Subscriptions = Arc<Mutex<ExternalFiles>>;

struct ActiveWatch {
  watcher: RecommendedWatcher,
  stop: Arc<AtomicBool>,
  extra_files: Subscriptions,
  extra_dirs: HashSet<PathBuf>,
}

impl Drop for ActiveWatch {
  fn drop(&mut self) {
    // 销毁窗口时不在 UI 线程 join 可能正在投递事件的线程。watcher 释放后通道断开。
    self.stop.store(true, Ordering::Relaxed);
  }
}

// 切换/关闭笔记区不能打断外部文件的防抖批次，两个通道各有独立的 watcher。
static NOTEBOOK: Mutex<Option<ActiveWatch>> = Mutex::new(None);
static EXTERNAL: Mutex<Option<ActiveWatch>> = Mutex::new(None);
static SUPPRESS_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

/// App 内部写盘/移动/改名/新建/删除后，让监听暂时忽略自己产生的通知。
pub fn suppress_for(duration: Duration) {
  let until = Instant::now() + duration;
  if let Ok(mut guard) = SUPPRESS_UNTIL.lock() {
    *guard = Some(until);
  }
}

fn is_suppressed() -> bool {
  let Ok(guard) = SUPPRESS_UNTIL.lock() else {
    return false;
  };
  guard.map(|until| Instant::now() < until).unwrap_or(false)
}

fn is_ignored_component(name: &str) -> bool {
  name.starts_with('.') || name == "node_modules" || name == "target"
}

fn path_is_visible(path: &Path, root: &Path) -> bool {
  let Ok(relative) = path.strip_prefix(root) else {
    return false;
  };
  if relative.as_os_str().is_empty() {
    return true;
  }
  !relative.components().any(|component| match component {
    Component::Normal(name) => name
      .to_str()
      .map(is_ignored_component)
      .unwrap_or(true),
    _ => false,
  })
}

/// 统一成小写、正斜杠、去掉 `\\?\` 前缀，用于外部路径比较。
fn normalize_path(path: &Path) -> String {
  crate::explorer_path(path).to_string_lossy().replace('\\', "/").to_lowercase()
}

fn same_path(left: &Path, right: &Path) -> bool {
  normalize_path(left) == normalize_path(right)
}

/// 笔记区只关心新建/删除/改名（路径结构变化）。
fn is_tree_kind(kind: &EventKind) -> bool {
  matches!(
    kind,
    EventKind::Any
      | EventKind::Create(_)
      | EventKind::Remove(_)
      | EventKind::Modify(ModifyKind::Name(_))
  )
}

/// 外部打开的文件关心任何变化（含原地改内容；Windows 上内容修改是 Modify(Any)）。
fn is_any_change_kind(kind: &EventKind) -> bool {
  matches!(
    kind,
    EventKind::Any | EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(_)
  )
}

// 冲突副本可能出现在平时忽略的 .mdynote/sync 内，也可能在本地保存抑制期到达。
fn conflict_arrived(event: &Event, root: Option<&Path>) -> bool {
  let Some(root) = root else { return false };
  if !is_any_change_kind(&event.kind) || matches!(event.kind, EventKind::Remove(_)) {
    return false;
  }
  event.paths.iter().any(|path| {
    let Ok(relative) = path.strip_prefix(root) else { return false };
    let name = relative.to_string_lossy();
    name.contains(".sync-conflict-")
      && crate::sync_conflict::original_path(&name.replace('\\', "/")).is_some()
  })
}

/// 返回 (是否需要刷新笔记区文件树, 命中的外部文件路径)。
fn event_flags(
  event: &Event,
  root: Option<&Path>,
  extra_files: &HashSet<PathBuf>,
) -> (bool, Vec<PathBuf>) {
  if event.paths.is_empty() {
    // 没带路径（或监听层只报告了未知变化）：交给笔记区完整扫描兜底。
    return (root.is_some(), Vec::new());
  }
  let mut tree_changed = false;
  let mut external: Vec<PathBuf> = Vec::new();
  for path in &event.paths {
    if is_any_change_kind(&event.kind)
      && extra_files.iter().any(|file| same_path(file, path))
      && !external.iter().any(|candidate| same_path(candidate, path))
    {
      external.push(path.clone());
    }
    if let Some(root) = root {
      if is_tree_kind(&event.kind) && path_is_visible(path, root) {
        tree_changed = true;
      }
    }
  }
  (tree_changed, external)
}

fn push_external(target: &mut Vec<String>, paths: &[PathBuf]) {
  for path in paths {
    if target.len() >= MAX_PATHS {
      return;
    }
    let text = crate::explorer_path(path).to_string_lossy().into_owned();
    if !target.contains(&text) {
      target.push(text);
    }
  }
}

fn wait_for_quiet(
  rx: &mpsc::Receiver<notify::Result<Event>>,
  root: Option<&Path>,
  extra_files: &HashSet<PathBuf>,
  tree_changed: &mut bool,
  conflict: &mut bool,
  external: &mut Vec<String>,
) -> bool {
  let first_at = Instant::now();
  let mut last_relevant = Instant::now();
  loop {
    if first_at.elapsed() >= MAX_WAIT {
      return true;
    }
    let quiet_left = DEBOUNCE.saturating_sub(last_relevant.elapsed());
    if quiet_left.is_zero() {
      return true;
    }
    match rx.recv_timeout(quiet_left.min(MAX_WAIT.saturating_sub(first_at.elapsed()))) {
      Ok(Ok(event)) => {
        let (tree, paths) = event_flags(&event, root, extra_files);
        let arrived = conflict_arrived(&event, root);
        *conflict |= arrived;
        if arrived || tree || !paths.is_empty() {
          last_relevant = Instant::now();
          if tree {
            *tree_changed = true;
          }
          push_external(external, &paths);
        }
      }
      Ok(Err(_)) => {
        // 监听错误（如缓冲区溢出）当作一次路径变化，交给前端完整扫描兜底。
        if root.is_some() {
          *tree_changed = true;
        }
        return true;
      }
      Err(mpsc::RecvTimeoutError::Timeout) => return true,
      Err(mpsc::RecvTimeoutError::Disconnected) => return false,
    }
  }
}

fn watch_loop(
  app: AppHandle,
  root: Option<PathBuf>,
  rx: mpsc::Receiver<notify::Result<Event>>,
  stop: Arc<AtomicBool>,
  extra_files: Subscriptions,
) {
  while !stop.load(Ordering::Relaxed) {
    let first = match rx.recv_timeout(Duration::from_millis(200)) {
      Ok(value) => value,
      Err(mpsc::RecvTimeoutError::Timeout) => continue,
      Err(mpsc::RecvTimeoutError::Disconnected) => return,
    };
    let snapshot = || {
      extra_files
        .lock()
        .map(|guard| guard.merged())
        .unwrap_or_default()
    };
    let current_extra = snapshot();
    let (mut tree_changed, external_paths) = match &first {
      Ok(event) => event_flags(event, root.as_deref(), &current_extra),
      Err(_) => (root.is_some(), Vec::new()),
    };
    let relevant = tree_changed || !external_paths.is_empty();
    let mut conflict = first.as_ref().is_ok_and(|event| conflict_arrived(event, root.as_deref()));
    if !conflict && (!relevant || (root.is_some() && is_suppressed())) {
      continue;
    }
    let mut external: Vec<String> = Vec::new();
    push_external(&mut external, &external_paths);
    if !wait_for_quiet(&rx, root.as_deref(), &current_extra, &mut tree_changed, &mut conflict, &mut external) {
      return;
    }
    if stop.load(Ordering::Relaxed) || (root.is_some() && !conflict && is_suppressed()) {
      continue;
    }
    if tree_changed || conflict {
      if let Some(root) = &root {
        let payload = json!({ "root": root.to_string_lossy() });
        if let Err(error) = app.emit_to(MAIN, "notebook-fs-changed", payload) {
          log::warn!("发送文件监听事件失败：{error}");
        }
      }
    }
    if !external.is_empty() {
      let subscriptions = extra_files.lock().map(|files| files.clone()).unwrap_or_default();
      for (label, watched) in subscriptions.0 {
        let paths: Vec<_> = external.iter()
          .filter(|path| watched.iter().any(|file| same_path(file, Path::new(path))))
          .collect();
        if !paths.is_empty() {
          if let Err(error) = app.emit_to(label.as_str(), "external-fs-changed", json!({ "paths": paths })) {
            log::warn!("发送外部文件监听事件失败：{error}");
          }
        }
      }
    }
  }
}

/// 合并两个窗口的文件，同一目录只订阅一次，不依赖笔记区是否打开。
fn apply_extra_watches(
  watcher: &mut RecommendedWatcher,
  extra_dirs: &mut HashSet<PathBuf>,
  files: &HashSet<PathBuf>,
) {
  let mut desired: HashSet<PathBuf> = HashSet::new();
  for file in files {
    let Some(parent) = file.parent() else { continue };
    let parent = std::fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    desired.insert(parent);
  }
  for dir in extra_dirs.iter() {
    if !desired.contains(dir) {
      let _ = watcher.unwatch(dir);
    }
  }
  for dir in desired.iter() {
    if !extra_dirs.contains(dir) {
      if let Err(error) = watcher.watch(dir, RecursiveMode::NonRecursive) {
        log::warn!("监听外部文件目录失败 {}：{error}", dir.display());
      }
    }
  }
  *extra_dirs = desired;
}

fn canonical_files(paths: Vec<String>) -> HashSet<PathBuf> {
  paths
    .into_iter()
    .filter_map(|path| {
      if path.trim().is_empty() {
        return None;
      }
      let path = PathBuf::from(path);
      Some(std::fs::canonicalize(&path).unwrap_or(path))
    })
    .collect()
}

fn create_watch(app: AppHandle, root: Option<PathBuf>) -> Result<ActiveWatch, String> {
  let (tx, rx) = mpsc::channel();
  let mut watcher = notify::recommended_watcher(move |result| {
    let _ = tx.send(result);
  })
  .map_err(|error| format!("创建文件监听失败：{error}"))?;
  if let Some(root) = &root {
    watcher
      .watch(root, RecursiveMode::Recursive)
      .map_err(|error| format!("监听笔记区失败：{error}"))?;
  }

  let extra_files = Subscriptions::default();
  let stop = Arc::new(AtomicBool::new(false));
  let thread_stop = Arc::clone(&stop);
  let thread_extra = Arc::clone(&extra_files);
  thread::Builder::new()
    .name("mdynote-file-watch".into())
    .spawn(move || watch_loop(app, root, rx, thread_stop, thread_extra))
    .map_err(|error| format!("启动文件监听线程失败：{error}"))?;
  Ok(ActiveWatch { watcher, stop, extra_files, extra_dirs: HashSet::new() })
}

pub fn start(app: AppHandle, root: String) -> Result<(), String> {
  let mut guard = NOTEBOOK.lock().map_err(|_| "监听状态不可用")?;
  *guard = None;
  if !root.trim().is_empty() {
    let root = std::fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
    *guard = Some(create_watch(app, Some(root))?);
  }
  Ok(())
}

pub fn stop() {
  if let Ok(mut guard) = NOTEBOOK.lock() {
    *guard = None;
  }
}

pub fn set_external_files(app: &AppHandle, label: &str, paths: Vec<String>) -> Result<(), String> {
  if !matches!(label, MAIN | FILES) {
    return Err("未知窗口".into());
  }
  let files = canonical_files(paths);
  let mut guard = EXTERNAL.lock().map_err(|_| "监听状态不可用")?;
  if guard.is_none() && !files.is_empty() {
    *guard = Some(create_watch(app.clone(), None)?);
  }
  let Some(active) = guard.as_mut() else { return Ok(()) };
  let merged = {
    let mut subscriptions = active.extra_files.lock().map_err(|_| "监听状态不可用")?;
    subscriptions.set(label, files);
    subscriptions.merged()
  };
  if merged.is_empty() {
    *guard = None;
  } else {
    apply_extra_watches(&mut active.watcher, &mut active.extra_dirs, &merged);
  }
  Ok(())
}

pub fn closed(app: &AppHandle, label: &str) {
  if label == MAIN {
    stop();
  }
  if let Err(error) = set_external_files(app, label, Vec::new()) {
    log::warn!("清理窗口文件监听失败：{error}");
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use notify::event::{DataChange, ModifyKind};

  #[test]
  fn subscriptions_merge_and_close_independently() {
    let mut files = ExternalFiles::default();
    let shared = PathBuf::from(r"C:\笔记.md");
    let main = PathBuf::from(r"C:\main.txt");
    let external = PathBuf::from(r"D:\external.md");
    files.set(FILES, HashSet::from([shared.clone(), external.clone()]));
    files.set(MAIN, HashSet::from([shared.clone(), main.clone()]));
    assert_eq!(files.merged(), HashSet::from([shared.clone(), main.clone(), external.clone()]));
    files.set(MAIN, HashSet::new());
    assert_eq!(files.merged(), HashSet::from([shared, external]));
    files.set(MAIN, HashSet::from([main.clone()]));
    files.set(FILES, HashSet::new());
    assert_eq!(files.merged(), HashSet::from([main]));
    files.set(MAIN, HashSet::new());
    assert!(files.merged().is_empty());
  }

  #[test]
  fn ignores_metadata_and_image_events_but_keeps_visible_paths() {
    let root = Path::new("/notes");
    assert!(!path_is_visible(Path::new("/notes/.mdynote/sync/images.json"), root));
    assert!(!path_is_visible(Path::new("/notes/.img/2026/a.jpg"), root));
    assert!(!path_is_visible(Path::new("/notes/node_modules/a/b.js"), root));
    assert!(!path_is_visible(Path::new("/notes/.hidden/a.md"), root));
    assert!(path_is_visible(Path::new("/notes/电子产品/装机2024.9.11.md"), root));
    assert!(path_is_visible(Path::new("/notes/电子产品"), root));
  }

  #[test]
  fn notebook_content_modify_is_not_a_tree_event() {
    let root = Path::new("/notes");
    let extra = HashSet::new();
    let modified = Event::new(EventKind::Modify(ModifyKind::Data(DataChange::Content)))
      .add_path(PathBuf::from("/notes/a.md"));
    assert_eq!(event_flags(&modified, Some(root), &extra), (false, vec![]));
    let created = Event::new(EventKind::Create(notify::event::CreateKind::Any))
      .add_path(PathBuf::from("/notes/a.md"));
    assert_eq!(event_flags(&created, Some(root), &extra), (true, vec![]));
    let renamed = Event::new(EventKind::Modify(ModifyKind::Name(notify::event::RenameMode::To)))
      .add_path(PathBuf::from("/notes/a.md"));
    assert_eq!(event_flags(&renamed, Some(root), &extra), (true, vec![]));
  }

  #[test]
  fn conflict_events_include_shared_config_but_not_normal_metadata() {
    let root = Path::new("/notes");
    let check = |name| conflict_arrived(&Event::new(EventKind::Create(notify::event::CreateKind::Any))
      .add_path(root.join(name)), Some(root));
    assert!(check(".mdynote/sync/meta.sync-conflict-20261222-183000-ABCDEFG.yaml"));
    assert!(check("docs/a.sync-conflict-20261222-183000-ABCDEFG.md"));
    assert!(!check(".mdynote/sync/meta.yaml"));
    assert!(!check(".mdynote/local/ui-state.json"));
  }

  #[test]
  fn external_file_any_change_is_forwarded() {
    let root = Path::new("/notes");
    let mut extra = HashSet::new();
    extra.insert(PathBuf::from("/other/data.json"));
    // 外部文件的原地内容修改（不刷新文件树）
    let modified = Event::new(EventKind::Modify(ModifyKind::Any))
      .add_path(PathBuf::from("/other/data.json"));
    assert_eq!(
      event_flags(&modified, Some(root), &extra),
      (false, vec![PathBuf::from("/other/data.json")])
    );
    // 没有笔记区根也能收到
    assert_eq!(
      event_flags(&modified, None, &extra),
      (false, vec![PathBuf::from("/other/data.json")])
    );
    // 同目录里其他文件的修改不算
    let unrelated = Event::new(EventKind::Modify(ModifyKind::Any))
      .add_path(PathBuf::from("/other/other.json"));
    assert_eq!(event_flags(&unrelated, Some(root), &extra), (false, vec![]));
    // 外部文件被删除
    let removed = Event::new(EventKind::Remove(notify::event::RemoveKind::Any))
      .add_path(PathBuf::from("/other/data.json"));
    assert_eq!(
      event_flags(&removed, Some(root), &extra),
      (false, vec![PathBuf::from("/other/data.json")])
    );
  }
}
