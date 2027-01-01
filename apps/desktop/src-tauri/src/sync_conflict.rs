use serde::{Deserialize, Serialize};
use std::{
  fs, io,
  path::{Path, PathBuf},
  sync::Mutex,
  time::UNIX_EPOCH,
};

const SYNC: &str = ".mdynote/sync";
const CHANGED: &str = "冲突文件已变化，请刷新后重新比较";
const UNSAFE: &str = "冲突文件路径不安全或原件不匹配";
static RESOLVING: Mutex<()> = Mutex::new(());

/// Syncthing: <stem>.sync-conflict-YYYYMMDD-HHMMSS-<short device ID>.<ext>.
/// 只接受笔记区内的正斜杠相对路径；不能用客户端提供的原件路径定位文件。
pub(crate) fn original_path(copy: &str) -> Option<String> {
  let (dir, name) = copy.rsplit_once('/').unwrap_or(("", copy));
  let (stem, ext) = name.rsplit_once('.')?;
  let (base, suffix) = stem.rsplit_once(".sync-conflict-")?;
  let mut parts = suffix.split('-');
  let (date, time, device) = (parts.next()?, parts.next()?, parts.next()?);
  if parts.next().is_some()
    || date.len() != 8
    || !date.bytes().all(|b| b.is_ascii_digit())
    || time.len() != 6
    || !time.bytes().all(|b| b.is_ascii_digit())
    || device.len() != 7
    || !device.bytes().all(|b| b.is_ascii_alphanumeric())
    || base.is_empty()
    || base.starts_with('.')
    || copy.contains(['\\', ':', '\0'])
    || copy
      .split('/')
      .any(|part| part.is_empty() || part.ends_with(['.', ' ']))
  {
    return None;
  }
  let file = format!("{base}.{ext}");
  if dir == SYNC {
    if !matches!(file.as_str(), "meta.yaml" | "images.json") {
      return None;
    }
  } else if !crate::is_note_file(Path::new(&file))
    || dir
      .split('/')
      .any(|p| p.starts_with('.') || matches!(p, "target" | "node_modules"))
  {
    return None;
  }
  Some(format!("{}{file}", &copy[..copy.len() - name.len()]))
}

fn linked(meta: &fs::Metadata) -> bool {
  #[cfg(windows)]
  {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_REPARSE_POINT 也包括目录联接点。
    meta.file_attributes() & 0x400 != 0
  }
  #[cfg(not(windows))]
  {
    meta.is_symlink()
  }
}

pub(super) fn collect(root: &Path, path: &Path, conflicts: &mut Vec<String>) -> bool {
  if !path
    .file_name()
    .and_then(|s| s.to_str())
    .is_some_and(|s| s.contains(".sync-conflict-"))
  {
    return false;
  }
  let Some(relative) = path.strip_prefix(root).ok().and_then(Path::to_str) else {
    return false;
  };
  let copy = relative.replace(std::path::MAIN_SEPARATOR, "/");
  if original_path(&copy).is_none() {
    return false;
  }
  conflicts.push(copy);
  true
}

/// 普通树跳过隐藏目录；仅额外枚举这一个目录，不递归进入其他应用数据。
pub(super) fn collect_metadata(root: &Path, conflicts: &mut Vec<String>) -> Result<(), String> {
  let mut dir = root.to_owned();
  for part in SYNC.split('/') {
    dir.push(part);
    match fs::symlink_metadata(&dir) {
      Ok(m) if m.is_dir() && !linked(&m) => (),
      Ok(_) => return Ok(()),
      Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
      Err(e) => return Err(format!("检查同步目录失败：{e}")),
    }
  }
  for entry in fs::read_dir(dir).map_err(|e| format!("读取同步目录失败：{e}"))? {
    let entry = entry.map_err(|e| format!("读取同步目录项失败：{e}"))?;
    if entry.file_type().is_ok_and(|ty| ty.is_file()) {
      collect(root, &entry.path(), conflicts);
    }
  }
  Ok(())
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
  original: String,
  copy: String,
  original_text: String,
  copy_text: String,
  original_time: u64,
  copy_time: u64,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Keep {
  Original,
  Copy,
}

fn read_side(root: &Path, relative: &str) -> Result<(String, u64), String> {
  let mut path = root.to_owned();
  for part in relative.split('/') {
    path.push(part);
    let meta = fs::symlink_metadata(&path).map_err(|e| format!("无法访问 {relative}：{e}"))?;
    if linked(&meta) || (!meta.is_file() && !meta.is_dir()) {
      return Err(UNSAFE.into());
    }
  }
  let checked = fs::canonicalize(&path).map_err(|e| format!("检查 {relative} 失败：{e}"))?;
  if !checked.starts_with(root) || checked != path || !checked.is_file() {
    return Err(UNSAFE.into());
  }
  let read = || -> io::Result<_> {
    use io::Read;
    let mut file = fs::File::open(&checked)?;
    let before = file.metadata()?.modified()?;
    let mut text = String::new();
    file.read_to_string(&mut text)?;
    if before != file.metadata()?.modified()? || before != fs::metadata(&checked)?.modified()? {
      return Err(io::Error::other(CHANGED));
    }
    let time = before
      .duration_since(UNIX_EPOCH)
      .map_err(io::Error::other)?;
    Ok((text, time.as_millis() as u64))
  };
  read().map_err(|e| format!("读取 {relative} 失败：{e}"))
}

fn snapshot_at(root: &Path, copy: &str) -> Result<Snapshot, String> {
  let original = original_path(copy).ok_or(UNSAFE)?;
  let (original_text, original_time) = read_side(root, &original)?;
  let (copy_text, copy_time) = read_side(root, copy)?;
  Ok(Snapshot {
    original,
    copy: copy.into(),
    original_text,
    copy_text,
    original_time,
    copy_time,
  })
}

fn notebook_root(root: &str) -> Result<PathBuf, String> {
  if !Path::new(root).is_absolute() {
    return Err(UNSAFE.into());
  }
  fs::canonicalize(root).map_err(|e| format!("笔记区不可访问：{e}"))
}

/// 只检查原件是否存在；不读取内容，也不创建目录或文件。
fn source_exists_at(root: &Path, copy: &str) -> Result<bool, String> {
  let original = original_path(copy).ok_or(UNSAFE)?;
  let parts: Vec<&str> = original.split('/').collect();
  let mut path = root.to_owned();
  for (index, part) in parts.iter().enumerate() {
    path.push(part);
    let meta = match fs::symlink_metadata(&path) {
      Ok(meta) => meta,
      Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
      Err(e) => return Err(format!("无法访问 {original}：{e}")),
    };
    if linked(&meta) {
      return Err(UNSAFE.into());
    }
    if index + 1 == parts.len() {
      return Ok(meta.is_file());
    }
    if !meta.is_dir() {
      return Ok(false);
    }
  }
  Ok(false)
}

#[tauri::command]
pub(crate) fn read_sync_conflict(root: String, copy: String) -> Result<Snapshot, String> {
  snapshot_at(&notebook_root(&root)?, &copy)
}

#[tauri::command]
pub(crate) fn sync_conflict_source_exists(root: String, copy: String) -> Result<bool, String> {
  source_exists_at(&notebook_root(&root)?, &copy)
}

// Linux 对同一目录中的两个文件原子换位，不支持交换的文件系统直接报错。
#[cfg(target_os = "linux")]
fn exchange(a: &Path, b: &Path) -> Result<(), String> {
  use std::{ffi::CString, os::unix::ffi::OsStrExt};
  unsafe extern "C" {
    fn renameat2(
      olddirfd: i32,
      old: *const std::ffi::c_char,
      newdirfd: i32,
      new: *const std::ffi::c_char,
      flags: u32,
    ) -> i32;
  }
  const AT_FDCWD: i32 = -100;
  const RENAME_EXCHANGE: u32 = 2;
  let a = CString::new(a.as_os_str().as_bytes()).map_err(|_| UNSAFE)?;
  let b = CString::new(b.as_os_str().as_bytes()).map_err(|_| UNSAFE)?;
  // SAFETY: 两个以 NUL 结尾的绝对路径在调用期间有效。
  if unsafe { renameat2(AT_FDCWD, a.as_ptr(), AT_FDCWD, b.as_ptr(), RENAME_EXCHANGE) } != 0 {
    return Err(format!("交换冲突文件失败：{}", io::Error::last_os_error()));
  }
  Ok(())
}

#[cfg(windows)]
fn exchange(a: &Path, b: &Path) -> Result<(), String> {
  // MoveFileW 不覆盖目标（包括回滚时并发创建的新文件）。
  fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
      fn MoveFileW(from: *const u16, to: *const u16) -> i32;
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(from), wide(to));
    // SAFETY: 两个路径均已通过文件系统验证，UTF-16 缓冲区以 NUL 结尾。
    if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } == 0 {
      return Err(io::Error::last_os_error());
    }
    Ok(())
  }
  let temp = a.with_file_name(format!(
    ".mdynote-swap-{}-{}.tmp",
    std::process::id(),
    std::time::SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_nanos()
  ));
  move_new(a, &temp).map_err(|e| format!("暂存原件失败：{e}"))?;
  let restore = |e: io::Error| format!("恢复失败：{e}，请检查 {} 和冲突文件", temp.display());
  if let Err(e) = move_new(b, a) {
    move_new(&temp, a).map_err(restore)?;
    return Err(format!("替换原件失败：{e}"));
  }
  if let Err(e) = move_new(&temp, b) {
    move_new(a, b)
      .and_then(|_| move_new(&temp, a))
      .map_err(restore)?;
    return Err(format!("交换冲突文件失败：{e}"));
  }
  Ok(())
}

fn resolve_with(
  root: &Path,
  mut snapshot: Snapshot,
  keep: Keep,
  recycle: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
  let _guard = RESOLVING.lock().map_err(|_| "无法锁定冲突操作")?;
  if original_path(&snapshot.copy).as_deref() != Some(snapshot.original.as_str()) {
    return Err(UNSAFE.into());
  }
  if snapshot_at(root, &snapshot.copy)? != snapshot {
    return Err(CHANGED.into());
  }
  // 与 read_side 使用同一套分段拼接（Windows 的 verbatim 路径不能含正斜杠）。
  let absolute = |relative: &str| {
    relative
      .split('/')
      .fold(root.to_owned(), |p, part| p.join(part))
  };
  let original = absolute(&snapshot.original);
  let copy = absolute(&snapshot.copy);
  if keep == Keep::Original {
    return recycle(&copy);
  }
  exchange(&original, &copy)?;
  std::mem::swap(&mut snapshot.original_text, &mut snapshot.copy_text);
  std::mem::swap(&mut snapshot.original_time, &mut snapshot.copy_time);
  // 换位后再读一次；外部改写或回收失败后状态不明时，不覆盖任何文件。
  if snapshot_at(root, &snapshot.copy)? != snapshot {
    return Err(CHANGED.into());
  }
  if let Err(error) = recycle(&copy) {
    if snapshot_at(root, &snapshot.copy).as_ref() == Ok(&snapshot) {
      exchange(&original, &copy).map_err(|e| format!("{error}；回滚失败：{e}"))?;
    }
    return Err(error);
  }
  Ok(())
}

#[tauri::command]
pub(crate) fn resolve_sync_conflict(
  root: String,
  snapshot: Snapshot,
  keep: Keep,
) -> Result<(), String> {
  crate::suppress_file_watch();
  resolve_with(&notebook_root(&root)?, snapshot, keep, |path| {
    trash::delete(path).map_err(|e| format!("移动到系统回收站失败：{e}"))
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  const ORIGINAL: &str = "文档/a.b.md";
  const COPY: &str = "文档/a.b.sync-conflict-20261222-190102-ABCDEFG.md";

  struct Fixture(PathBuf);

  impl Fixture {
    fn new() -> Self {
      use std::sync::atomic::{AtomicUsize, Ordering};
      static NEXT: AtomicUsize = AtomicUsize::new(0);
      let root = std::env::temp_dir().join(format!(
        "mdynote-conflict-test-{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
          .duration_since(UNIX_EPOCH)
          .unwrap()
          .as_nanos(),
        NEXT.fetch_add(1, Ordering::Relaxed)
      ));
      fs::create_dir(&root).unwrap();
      let root = fs::canonicalize(root).unwrap();
      fs::create_dir(root.join("文档")).unwrap();
      fs::write(root.join(ORIGINAL), "原件\r\n").unwrap();
      fs::write(root.join(COPY), "副本\n").unwrap();
      Self(root)
    }
  }

  impl Drop for Fixture {
    fn drop(&mut self) {
      fs::remove_dir_all(&self.0).unwrap();
    }
  }

  #[test]
  fn scans_only_supported_copies_and_keeps_orphans_visible_for_review() {
    let Fixture(ref root) = Fixture::new();
    fs::create_dir_all(root.join(SYNC)).unwrap();
    let mut expected = vec![
      COPY,
      "a.sync-conflict-20261222-190102-ABCDEFG.MARKDOWN",
      "b.sync-conflict-20261222-190102-ABCDEFG.txt",
      ".mdynote/sync/meta.sync-conflict-20261222-190102-ABCDEFG.yaml",
      ".mdynote/sync/images.sync-conflict-20261222-190102-ABCDEFG.json",
    ];
    for name in &expected[1..] {
      fs::write(root.join(name), "copy").unwrap();
    }
    let ordinary = [
      "a.sync-conflict-short.md",
      "a.sync-conflict-20261222-190102-ABCDEFG.png",
      "meta.sync-conflict-20261222-190102-ABCDEFG.yaml",
    ];
    for name in ordinary {
      fs::write(root.join(name), "other").unwrap();
    }
    let data = crate::notebook_data(root).unwrap();
    expected.sort_unstable();
    assert_eq!(data.sync_conflicts, expected);
    assert!(
      data
        .entries
        .iter()
        .all(|e| !expected.contains(&e.path.as_str()))
    );
    for name in ordinary {
      assert!(data.entries.iter().any(|e| e.path == name));
    }
    assert!(snapshot_at(root, expected[0]).is_err());
    assert_eq!(original_path(COPY).as_deref(), Some(ORIGINAL));
    assert_eq!(
      original_path(expected[0]).as_deref(),
      Some(".mdynote/sync/images.json")
    );
  }

  #[test]
  fn checks_source_existence_without_requiring_the_copy_to_be_readable() {
    let Fixture(ref root) = Fixture::new();
    assert!(source_exists_at(root, COPY).unwrap());
    fs::remove_file(root.join(ORIGINAL)).unwrap();
    assert!(!source_exists_at(root, COPY).unwrap());
    assert!(source_exists_at(root, &format!("../{COPY}")).is_err());
  }

  #[test]
  fn rejects_unsafe_mismatched_missing_or_changed_pairs_before_recycling() {
    let Fixture(ref root) = Fixture::new();
    for prefix in ["/", "../", "a/../", "a//", "C:/", "a\\", ".git/"] {
      assert!(original_path(&format!("{prefix}{COPY}")).is_none());
    }
    for i in 0..5 {
      let mut s = snapshot_at(root, COPY).unwrap();
      match i {
        0 => s.original = "a.b.md".into(),
        1 => s.copy_time += 1,
        2 => s.original_time += 1,
        3 => s.copy_text.clear(),
        _ => s.original_text.clear(),
      }
      assert!(resolve_with(root, s, Keep::Copy, |_| panic!("不能回收")).is_err());
    }
    let s = snapshot_at(root, COPY).unwrap();
    fs::rename(root.join(ORIGINAL), root.join("moved.md")).unwrap();
    assert!(snapshot_at(root, COPY).is_err());
    assert!(resolve_with(root, s, Keep::Original, |_| panic!("不能回收")).is_err());
    assert_eq!(fs::read_to_string(root.join(COPY)).unwrap(), "副本\n");
  }

  #[cfg(target_os = "linux")]
  #[test]
  fn rejects_linked_parent_and_linked_original() {
    use std::os::unix::fs::symlink;
    let Fixture(ref root) = Fixture::new();
    let outside = Fixture::new();
    symlink(outside.0.join("文档"), root.join("alias")).unwrap();
    assert!(snapshot_at(root, &COPY.replace("文档", "alias")).is_err());
    fs::rename(root.join(ORIGINAL), root.join("moved.md")).unwrap();
    symlink(outside.0.join(ORIGINAL), root.join(ORIGINAL)).unwrap();
    assert!(snapshot_at(root, COPY).is_err());
  }

  #[test]
  fn recycles_only_the_discarded_version_and_preserves_the_kept_mtime() {
    for keep in [Keep::Original, Keep::Copy] {
      let Fixture(ref root) = Fixture::new();
      let s = read_sync_conflict(root.to_str().unwrap().into(), COPY.into()).unwrap();
      let (winner, loser, time) = if keep == Keep::Original {
        ("原件\r\n", "副本\n", s.original_time)
      } else {
        ("副本\n", "原件\r\n", s.copy_time)
      };
      resolve_with(root, s, keep, |path| {
        assert_eq!(path, root.join(COPY));
        assert_eq!(fs::read_to_string(path).unwrap(), loser);
        fs::rename(path, root.join("mock-recycled")).map_err(|e| e.to_string())
      })
      .unwrap();
      assert_eq!(read_side(root, ORIGINAL).unwrap(), (winner.into(), time));
      assert!(!root.join(COPY).exists());
    }
  }

  #[test]
  fn failed_recycle_restores_both_files() {
    for keep in [Keep::Original, Keep::Copy] {
      let Fixture(ref root) = Fixture::new();
      let before = snapshot_at(root, COPY).unwrap();
      let result = resolve_with(root, snapshot_at(root, COPY).unwrap(), keep, |_| {
        Err("mock".into())
      });
      assert_eq!(result, Err("mock".into()));
      assert_eq!(snapshot_at(root, COPY).unwrap(), before);
    }
  }
}
