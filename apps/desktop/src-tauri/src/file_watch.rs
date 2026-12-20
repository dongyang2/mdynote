//! Windows 文件监听。
//!
//! 两条互不影响的通道：
//! 1. 笔记区根目录（递归）：只关心**路径变化**（新建/删除/改名），发
//!    `notebook-fs-changed {root}` 让前端重扫文件树；内容修改仍由轮询/保存时检查。
//! 2. 外部打开的文件：监听其所在目录（非递归，同一目录只订阅一次），任何变化
//!    （含原地改内容）都发 `external-fs-changed {paths}`，由前端按“磁盘优先”对账。
//!
//! 事件按 500ms 静默防抖合并，最长等待 2s；App 自己写入/移动后的短暂抑制窗口内
//! 不产生通知。`notify` 在 Windows 上由 ReadDirectoryChangesW 驱动，不做轮询。

use notify::{
  event::ModifyKind, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use serde_json::json;
use std::{
  collections::HashSet,
  path::{Component, Path, PathBuf},
  sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc, Mutex,
  },
  thread::{self, JoinHandle},
  time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

const DEBOUNCE: Duration = Duration::from_millis(500);
const MAX_WAIT: Duration = Duration::from_secs(2);
const MAX_PATHS: usize = 200;

struct ActiveWatch {
  watcher: RecommendedWatcher,
  stop: Arc<AtomicBool>,
  handle: Option<JoinHandle<()>>,
  root: Option<PathBuf>,
  /// 当前监听的外部文件（规范化绝对路径），和监听线程共享。
  extra_files: Arc<Mutex<HashSet<PathBuf>>>,
  /// 已经订阅的外部文件所在目录。
  extra_dirs: HashSet<PathBuf>,
}

static ACTIVE: Mutex<Option<ActiveWatch>> = Mutex::new(None);
/// 前端登记的外部文件集合；监听尚未启动时先存下来，启动时再订阅。
static PENDING_EXTRA: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);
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
  let text = path.to_string_lossy().replace('\\', "/");
  let text = text.strip_prefix("//?/").unwrap_or(&text).to_string();
  if cfg!(windows) {
    text.to_lowercase()
  } else {
    text
  }
}

fn path_is_under(path: &Path, root: &Path) -> bool {
  let root_norm = normalize_path(root);
  let path_norm = normalize_path(path);
  if path_norm == root_norm {
    return true;
  }
  let prefix = if root_norm.ends_with('/') {
    root_norm
  } else {
    format!("{root_norm}/")
  };
  path_norm.starts_with(&prefix)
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
    let text = path.to_string_lossy().to_string();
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
    match rx.recv_timeout(quiet_left) {
      Ok(Ok(event)) => {
        let (tree, paths) = event_flags(&event, root, extra_files);
        if tree || !paths.is_empty() {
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
  extra_files: Arc<Mutex<HashSet<PathBuf>>>,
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
        .map(|guard| guard.clone())
        .unwrap_or_default()
    };
    let current_extra = snapshot();
    let (mut tree_changed, external_paths) = match &first {
      Ok(event) => event_flags(event, root.as_deref(), &current_extra),
      Err(_) => (root.is_some(), Vec::new()),
    };
    let relevant = tree_changed || !external_paths.is_empty();
    if !relevant || is_suppressed() {
      continue;
    }
    let mut external: Vec<String> = Vec::new();
    push_external(&mut external, &external_paths);
    let current_extra = snapshot();
    if !wait_for_quiet(&rx, root.as_deref(), &current_extra, &mut tree_changed, &mut external) {
      return;
    }
    if stop.load(Ordering::Relaxed) || is_suppressed() {
      continue;
    }
    if tree_changed {
      if let Some(root) = &root {
        let payload = json!({ "root": root.to_string_lossy() });
        if let Err(error) = app.emit("notebook-fs-changed", payload) {
          log::warn!("发送文件监听事件失败：{error}");
        }
      }
    }
    if !external.is_empty() {
      let payload = json!({ "paths": external });
      if let Err(error) = app.emit("external-fs-changed", payload) {
        log::warn!("发送外部文件监听事件失败：{error}");
      }
    }
  }
}

/// 把外部文件所在目录订阅到当前 watcher 上（笔记区内部已递归监听，跳过）。
fn apply_extra_watches(
  watcher: &mut RecommendedWatcher,
  root: Option<&Path>,
  extra_dirs: &mut HashSet<PathBuf>,
  files: &HashSet<PathBuf>,
) {
  let mut desired: HashSet<PathBuf> = HashSet::new();
  for file in files {
    let Some(parent) = file.parent() else { continue };
    if root.is_some_and(|root| path_is_under(parent, root)) {
      continue;
    }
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

pub fn start(app: AppHandle, root: Option<PathBuf>) -> Result<(), String> {
  stop();
  let root = match root {
    Some(root) if !root.as_os_str().is_empty() => Some(
      std::fs::canonicalize(&root)
        .map_err(|error| format!("笔记区不可访问：{error}"))?,
    ),
    _ => None,
  };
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

  let extra_files = match PENDING_EXTRA.lock() {
    Ok(guard) => guard.clone().unwrap_or_default(),
    Err(_) => HashSet::new(),
  };
  let mut extra_dirs: HashSet<PathBuf> = HashSet::new();
  apply_extra_watches(&mut watcher, root.as_deref(), &mut extra_dirs, &extra_files);

  let shared_extra = Arc::new(Mutex::new(extra_files));
  let stop = Arc::new(AtomicBool::new(false));
  let thread_stop = Arc::clone(&stop);
  let thread_root = root.clone();
  let thread_extra = Arc::clone(&shared_extra);
  let handle = thread::Builder::new()
    .name("mdynote-file-watch".into())
    .spawn(move || watch_loop(app, thread_root, rx, thread_stop, thread_extra))
    .map_err(|error| format!("启动文件监听线程失败：{error}"))?;
  let mut guard = ACTIVE.lock().map_err(|_| "监听状态不可用".to_string())?;
  *guard = Some(ActiveWatch {
    watcher,
    stop,
    handle: Some(handle),
    root,
    extra_files: shared_extra,
    extra_dirs,
  });
  Ok(())
}

/// 更新需要监听的外部文件（打开的独立文件标签）。路径是绝对路径。
pub fn set_external_files(paths: Vec<String>) -> Result<(), String> {
  let files = canonical_files(paths);
  if let Ok(mut pending) = PENDING_EXTRA.lock() {
    *pending = Some(files.clone());
  }
  let mut guard = ACTIVE.lock().map_err(|_| "监听状态不可用".to_string())?;
  let Some(active) = guard.as_mut() else {
    return Ok(());
  };
  apply_extra_watches(
    &mut active.watcher,
    active.root.as_deref(),
    &mut active.extra_dirs,
    &files,
  );
  if let Ok(mut shared) = active.extra_files.lock() {
    *shared = files;
  }
  Ok(())
}

pub fn stop() {
  let active = match ACTIVE.lock() {
    Ok(mut guard) => guard.take(),
    Err(_) => None,
  };
  if let Some(mut active) = active {
    active.stop.store(true, Ordering::Relaxed);
    drop(active.watcher);
    if let Some(handle) = active.handle.take() {
      let _ = handle.join();
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use notify::event::{DataChange, ModifyKind};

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
