use serde::{Deserialize, Serialize};
use std::{
  fs,
  path::{Path, PathBuf},
  time::{SystemTime, UNIX_EPOCH},
};

const INDEX_RELATIVE: &str = ".mdynote/sync/images.json";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ImageReference {
  /// 引用图片的笔记路径（相对笔记区，POSIX）。
  pub note: String,
  /// 笔记里实际使用的 Markdown 图片链接。
  pub link: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ImageRecord {
  /// 图片内容 SHA-256；同内容的不同文件名会共享同一个 id。
  pub id: String,
  pub filename: String,
  /// 相对笔记区的图片路径，POSIX，例如 .img/2026/Chimera表1.png
  pub path: String,
  #[serde(default)]
  pub references: Vec<ImageReference>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ImageIndex {
  pub version: u32,
  /// images.json 自身的版本时间（Unix 毫秒）；仅在 images 实际变化时推进。
  #[serde(default)]
  pub update: u64,
  #[serde(default)]
  pub images: Vec<ImageRecord>,
}

impl Default for ImageIndex {
  fn default() -> Self {
    Self {
      version: 1,
      update: 0,
      images: Vec::new(),
    }
  }
}

fn index_path(root: &Path) -> PathBuf {
  root.join(INDEX_RELATIVE)
}

fn now_millis() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|duration| duration.as_millis() as u64)
    .unwrap_or(0)
}

/// 仅在 images 内容变化后调用；同一设备内保持严格递增。
pub fn touch_update(index: &mut ImageIndex) {
  index.update = now_millis().max(index.update.saturating_add(1));
}

pub fn load(root: &Path) -> Result<ImageIndex, String> {
  let path = index_path(root);
  if !path.exists() {
    return Ok(ImageIndex::default());
  }
  let text = fs::read_to_string(&path).map_err(|error| format!("读取图片索引失败：{error}"))?;
  if text.trim().is_empty() {
    return Ok(ImageIndex::default());
  }
  let mut index: ImageIndex =
    serde_json::from_str(&text).map_err(|error| format!("图片索引格式错误：{error}"))?;
  if index.version == 0 {
    index.version = 1;
  }
  Ok(index)
}

pub fn save(root: &Path, index: &ImageIndex) -> Result<(), String> {
  let path = index_path(root);
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent).map_err(|error| format!("创建图片索引目录失败：{error}"))?;
  }
  let text =
    serde_json::to_string_pretty(index).map_err(|error| format!("图片索引编码失败：{error}"))?;
  let temp = path.with_file_name(format!(".images.json.{}.tmp", std::process::id()));
  fs::write(&temp, text).map_err(|error| format!("写入图片索引失败：{error}"))?;
  if path.exists() {
    let _ = fs::remove_file(&path);
  }
  fs::rename(&temp, &path).map_err(|error| format!("保存图片索引失败：{error}"))
}

pub fn references_for_path(root: &Path, path: &str) -> Result<Vec<ImageReference>, String> {
  let index = load(root)?;
  Ok(
    index
      .images
      .iter()
      .find(|image| image.path == path)
      .map(|image| image.references.clone())
      .unwrap_or_default(),
  )
}

fn find_by_path_mut<'a>(index: &'a mut ImageIndex, path: &str) -> Option<&'a mut ImageRecord> {
  index.images.iter_mut().find(|image| image.path == path)
}

fn upsert_reference(references: &mut Vec<ImageReference>, note: &str, link: &str) -> bool {
  if let Some(reference) = references.iter_mut().find(|item| item.note == note) {
    if reference.link != link {
      reference.link = link.to_string();
      return true;
    }
    false
  } else {
    references.push(ImageReference {
      note: note.to_string(),
      link: link.to_string(),
    });
    true
  }
}

pub fn register(
  root: &Path,
  note_path: &str,
  workspace_path: &str,
  filename: &str,
  id: &str,
  link: &str,
) -> Result<(), String> {
  let mut index = load(root)?;
  let mut changed = false;
  if let Some(record) = find_by_path_mut(&mut index, workspace_path) {
    if record.id != id {
      record.id = id.to_string();
      changed = true;
    }
    if record.filename != filename {
      record.filename = filename.to_string();
      changed = true;
    }
    if upsert_reference(&mut record.references, note_path, link) {
      changed = true;
    }
  } else {
    index.images.push(ImageRecord {
      id: id.to_string(),
      filename: filename.to_string(),
      path: workspace_path.to_string(),
      references: vec![ImageReference {
        note: note_path.to_string(),
        link: link.to_string(),
      }],
    });
    changed = true;
  }
  if !changed {
    return Ok(());
  }
  touch_update(&mut index);
  save(root, &index)
}

/// 用当前笔记里实际出现的图片链接更新索引；不扫描笔记区。
pub fn sync_references(
  root: &Path,
  note_path: &str,
  links: &[(String, String)],
) -> Result<(), String> {
  let mut index = load(root)?;
  let mut changed = false;
  for record in &mut index.images {
    let matched = links
      .iter()
      .find(|(workspace_path, _)| workspace_path == &record.path);
    if let Some((_, link)) = matched {
      let current = record
        .references
        .iter()
        .find(|item| item.note == note_path)
        .map(|item| item.link.clone());
      if current.as_deref() != Some(link.as_str()) {
        upsert_reference(&mut record.references, note_path, link);
        changed = true;
      }
    } else if record.references.iter().any(|item| item.note == note_path) {
      record.references.retain(|item| item.note != note_path);
      changed = true;
    }
  }
  if changed {
    touch_update(&mut index);
    save(root, &index)?;
  }
  Ok(())
}

/// 改名后只更新索引里记录的引用笔记对应的 link，不做全盘扫描。
pub fn apply_rename(
  root: &Path,
  old_path: &str,
  new_path: &str,
  new_filename: &str,
  links: &[(String, String)],
) -> Result<bool, String> {
  let mut index = load(root)?;
  let Some(record) = find_by_path_mut(&mut index, old_path) else {
    return Ok(false);
  };
  record.path = new_path.to_string();
  record.filename = new_filename.to_string();
  for reference in &mut record.references {
    if let Some((_, link)) = links.iter().find(|(note, _)| note == &reference.note) {
      reference.link = link.clone();
    }
  }
  touch_update(&mut index);
  save(root, &index)?;
  Ok(true)
}

/// 笔记移动后同步索引：引用里的笔记路径换成新路径，链接换成新相对链接。
/// `links` 是（图片相对笔记区路径，新的 Markdown 链接），只更新索引里已有的引用。
pub fn move_note_references(
  root: &Path,
  old_note: &str,
  new_note: &str,
  links: &[(String, String)],
) -> Result<(), String> {
  let mut index = load(root)?;
  let mut changed = false;
  for record in &mut index.images {
    let new_link = links
      .iter()
      .find(|(workspace_path, _)| workspace_path == &record.path)
      .map(|(_, link)| link.clone());
    for reference in &mut record.references {
      if reference.note != old_note {
        continue;
      }
      reference.note = new_note.to_string();
      if let Some(link) = &new_link {
        reference.link = link.clone();
      }
      changed = true;
    }
  }
  if changed {
    touch_update(&mut index);
    save(root, &index)?;
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  fn temp_dir() -> PathBuf {
    let stamp = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let path = std::env::temp_dir().join(format!("mdynote-image-index-{stamp}"));
    fs::create_dir_all(&path).unwrap();
    path
  }

  #[test]
  fn registers_and_syncs_references() {
    let root = temp_dir();
    register(
      &root,
      "a/note.md",
      ".img/2026/x.png",
      "x.png",
      "sha",
      "../../.img/2026/x.png",
    )
    .unwrap();
    let first = load(&root).unwrap();
    assert!(first.update > 0);
    register(
      &root,
      "a/note.md",
      ".img/2026/x.png",
      "x.png",
      "sha",
      "../../.img/2026/x.png",
    )
    .unwrap();
    let repeated = load(&root).unwrap();
    assert_eq!(repeated.update, first.update);
    register(
      &root,
      "b/note.md",
      ".img/2026/x.png",
      "x.png",
      "sha",
      "../../.img/2026/x.png",
    )
    .unwrap();
    let index = load(&root).unwrap();
    assert!(index.update > first.update);
    assert_eq!(index.images.len(), 1);
    assert_eq!(index.images[0].references.len(), 2);

    sync_references(
      &root,
      "b/note.md",
      &[(".img/2026/x.png".into(), "../../.img/2026/x.png".into())],
    )
    .unwrap();
    sync_references(&root, "a/note.md", &[]).unwrap();
    let index = load(&root).unwrap();
    assert_eq!(index.images[0].references.len(), 1);
    assert_eq!(index.images[0].references[0].note, "b/note.md");

    apply_rename(
      &root,
      ".img/2026/x.png",
      ".img/2026/y.png",
      "y.png",
      &[("b/note.md".into(), "../../.img/2026/y.png".into())],
    )
    .unwrap();
    let index = load(&root).unwrap();
    assert_eq!(index.images[0].path, ".img/2026/y.png");
    assert_eq!(index.images[0].references[0].link, "../../.img/2026/y.png");
    fs::remove_dir_all(root).unwrap();
  }
}
