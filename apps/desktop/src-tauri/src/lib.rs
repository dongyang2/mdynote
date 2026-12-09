use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
  fs,
  path::{Component, Path, PathBuf},
  time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use tauri_plugin_clipboard_manager::ClipboardExt;

mod image_index;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct NotebookEntry {
  path: String,
  name: String,
  title: String,
  kind: String,
  /// 稳定 ID：Markdown 来自 frontmatter，文件夹来自 .mdynote-id，其他文件为空。
  id: Option<String>,
  created: u64,
  modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NotebookData {
  root: String,
  name: String,
  entries: Vec<NotebookEntry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedMarkdownFile {
  /// 绝对路径。前端只把它当独立文件，不写进笔记区索引/元数据。
  path: String,
  name: String,
  content: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct SavedImage {
  /// 相对当前笔记文件的 Markdown 路径，例如 ../../.img/2026/20261129101421.png
  path: String,
  /// 相对笔记区根目录的路径，例如 .img/2026/20261129101421.png
  workspace_path: String,
  /// 图片内容 SHA-256，图片索引里的 id
  id: String,
  filename: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct RenamedReference {
  note: String,
  old_link: String,
  new_link: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct RenamedImage {
  path: String,
  workspace_path: String,
  filename: String,
  references: Vec<RenamedReference>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct MovedNoteLink {
  /// 移动前笔记里的图片链接（原样文本）。
  old: String,
  /// 移动后应使用的相对链接。
  new: String,
  /// 图片相对笔记区根目录的路径，用于同步图片索引。
  workspace: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MovedNote {
  entry: NotebookEntry,
  links: Vec<MovedNoteLink>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct MovedFolderNote {
  old_path: String,
  new_path: String,
  links: Vec<MovedNoteLink>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct MovedFolder {
  entry: NotebookEntry,
  notes: Vec<MovedFolderNote>,
}

fn millis(time: std::io::Result<SystemTime>) -> u64 {
  time
    .ok()
    .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
    .map(|value| value.as_millis() as u64)
    .unwrap_or(0)
}

fn is_note_file(path: &Path) -> bool {
  path
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| {
      matches!(
        value.to_ascii_lowercase().as_str(),
        "md" | "markdown" | "txt"
      )
    })
    .unwrap_or(false)
}

fn is_markdown_file(path: &Path) -> bool {
  path
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| matches!(value.to_ascii_lowercase().as_str(), "md" | "markdown"))
    .unwrap_or(false)
}

fn frontmatter_title(path: &Path) -> Option<String> {
  if !is_note_file(path) {
    return None;
  }
  let text = fs::read_to_string(path).ok()?;
  let rest = text.strip_prefix("---")?;
  let end = rest.find("\n---")?;
  let frontmatter = &rest[..end];
  for line in frontmatter.lines() {
    if let Some(value) = line.strip_prefix("title:") {
      let value = value.trim().trim_matches('"').trim_matches('\'').trim();
      if !value.is_empty() {
        return Some(value.to_string());
      }
    }
  }
  None
}

fn frontmatter_id(path: &Path) -> Option<String> {
  if !is_markdown_file(path) {
    return None;
  }
  let text = fs::read_to_string(path).ok()?;
  let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
  let rest = text.strip_prefix("---")?;
  let end = rest.find("\n---")?;
  for line in rest[..end].lines() {
    if let Some(value) = line.strip_prefix("id:") {
      let value = value.trim().trim_matches('"').trim_matches('\'').trim();
      if !value.is_empty() {
        return Some(value.to_string());
      }
    }
  }
  None
}

fn folder_id(path: &Path) -> Option<String> {
  let value = fs::read_to_string(path.join(".mdynote-id")).ok()?;
  let value = value.trim();
  if value.is_empty() {
    None
  } else {
    Some(value.to_string())
  }
}

fn entry_for(path: &Path, root: &Path, kind: &str) -> NotebookEntry {
  let metadata = fs::metadata(path).ok();
  let name = path
    .file_name()
    .and_then(|value| value.to_str())
    .unwrap_or_default()
    .to_string();
  let extension = path
    .extension()
    .and_then(|value| value.to_str())
    .unwrap_or_default()
    .to_ascii_lowercase();
  let title = if kind == "note" {
    if extension == "md" || extension == "markdown" {
      frontmatter_title(path).unwrap_or_else(|| {
        path
          .file_stem()
          .and_then(|value| value.to_str())
          .unwrap_or(&name)
          .to_string()
      })
    } else {
      // 非 Markdown 文件（如 .txt）在文件树里保留完整后缀。
      name.clone()
    }
  } else {
    name.clone()
  };
  let created = metadata
    .as_ref()
    .map(|value| millis(value.created()))
    .unwrap_or(0);
  let modified = metadata
    .as_ref()
    .map(|value| millis(value.modified()))
    .unwrap_or(0);
  let id = if kind == "folder" {
    folder_id(path)
  } else if kind == "note" {
    frontmatter_id(path)
  } else {
    None
  };

  NotebookEntry {
    path: path
      .strip_prefix(root)
      .unwrap_or(path)
      .to_string_lossy()
      .replace('\\', "/"),
    name,
    title,
    kind: kind.to_string(),
    id,
    created,
    modified,
  }
}

fn walk(root: &Path, current: &Path, entries: &mut Vec<NotebookEntry>) -> Result<(), String> {
  let directory = fs::read_dir(current).map_err(|error| format!("读取目录失败：{error}"))?;
  for item in directory {
    let item = item.map_err(|error| format!("读取目录项失败：{error}"))?;
    let path = item.path();
    let name = item.file_name().to_string_lossy().to_string();

    // 隐藏文件和隐藏文件夹统一忽略，避免把 .gitignore、.stignore 等带进文件树。
    if name.starts_with('.') || name == "node_modules" || name == "target" {
      continue;
    }
    if path.is_dir() {
      entries.push(entry_for(&path, root, "folder"));
      walk(root, &path, entries)?;
    } else if path.is_file() {
      let kind = if is_note_file(&path) { "note" } else { "file" };
      entries.push(entry_for(&path, root, kind));
    }
  }
  Ok(())
}

fn copy_dir_missing(source: &Path, target: &Path) -> std::io::Result<()> {
  fs::create_dir_all(target)?;
  for item in fs::read_dir(source)? {
    let item = item?;
    let from = item.path();
    let to = target.join(item.file_name());
    if from.is_dir() {
      copy_dir_missing(&from, &to)?;
    } else if !to.exists() {
      fs::copy(&from, &to)?;
    }
  }
  Ok(())
}

/// 旧版笔记区使用 .mnote；首次打开时迁移到 .mdynote。
fn migrate_notebook_dir(root: &Path) -> Result<(), String> {
  let old = root.join(".mnote");
  let new = root.join(".mdynote");
  if !old.exists() {
    return Ok(());
  }
  if !new.exists() {
    fs::rename(&old, &new).or_else(|_| {
      copy_dir_missing(&old, &new).and_then(|_| fs::remove_dir_all(&old))
    })
    .map_err(|error| format!("迁移 .mnote 到 .mdynote 失败：{error}"))?;
    return Ok(());
  }
  // 两边都存在时合并缺失文件，保留 .mdynote 已有内容。
  copy_dir_missing(&old, &new)
    .and_then(|_| fs::remove_dir_all(&old))
    .map_err(|error| format!("合并 .mnote 到 .mdynote 失败：{error}"))
}

#[cfg(target_os = "windows")]
fn migrate_app_data_dir() {
  let Some(local) = std::env::var_os("LOCALAPPDATA") else {
    return;
  };
  let local = PathBuf::from(local);
  let old = local.join("com.mnote.desktop");
  let new = local.join("com.mdynote.desktop");
  if !old.is_dir() || new.exists() {
    return;
  }
  let _ = fs::rename(&old, &new).or_else(|_| {
    copy_dir_missing(&old, &new)
  });
}

fn notebook_data(root: &Path) -> Result<NotebookData, String> {
  let root = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  migrate_notebook_dir(&root)?;
  let mut entries = Vec::new();
  walk(&root, &root, &mut entries)?;
  let name = root
    .file_name()
    .and_then(|value| value.to_str())
    .unwrap_or("笔记区")
    .to_string();
  Ok(NotebookData {
    root: root.to_string_lossy().to_string(),
    name,
    entries,
  })
}

#[cfg(target_os = "windows")]
fn explorer_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

fn safe_join(root: &str, relative: &str) -> Result<PathBuf, String> {
  let root_path = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  if relative.contains("..") {
    return Err("路径不能包含 ..".into());
  }
  let candidate = if relative.is_empty() {
    root_path.clone()
  } else {
    root_path.join(relative)
  };

  if candidate.exists() {
    let canonical = fs::canonicalize(&candidate).map_err(|error| format!("路径无效：{error}"))?;
    if !canonical.starts_with(&root_path) {
      return Err("路径不在当前笔记区内".into());
    }
    Ok(canonical)
  } else {
    let parent = candidate.parent().ok_or("路径没有父目录")?;
    let canonical_parent =
      fs::canonicalize(parent).map_err(|error| format!("父目录无效：{error}"))?;
    if !canonical_parent.starts_with(&root_path) {
      return Err("路径不在当前笔记区内".into());
    }
    Ok(candidate)
  }
}

fn check_name(name: &str) -> Result<(), String> {
  let trimmed = name.trim();
  if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
    return Err("名称不能为空".into());
  }
  if trimmed
    .chars()
    .any(|value| matches!(value, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
  {
    return Err("名称包含非法字符".into());
  }
  Ok(())
}

fn image_extension(extension: &str) -> Result<String, String> {
  let extension = extension.trim().trim_start_matches('.').to_ascii_lowercase();
  match extension.as_str() {
    "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "avif" => {
      Ok(if extension == "jpeg" {
        "jpg".into()
      } else {
        extension
      })
    }
    _ => Err(format!("不支持的图片格式：{extension}")),
  }
}

fn image_stamp(stamp: &str) -> Result<String, String> {
  let stamp = stamp.trim();
  if stamp.len() != 14 || !stamp.bytes().all(|value| value.is_ascii_digit()) {
    return Err("图片时间戳无效".into());
  }
  let year: u32 = stamp[..4].parse().map_err(|_| "图片时间戳无效")?;
  if !(1970..=9999).contains(&year) {
    return Err("图片时间戳无效".into());
  }
  Ok(stamp.to_string())
}

fn image_sha(bytes: &[u8]) -> String {
  let digest = Sha256::digest(bytes);
  digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn unique_file_path(dir: &Path, base: &str, extension: &str) -> PathBuf {
  let mut index = 0u32;
  loop {
    let filename = if index == 0 {
      format!("{base}.{extension}")
    } else {
      format!("{base} ({index}).{extension}")
    };
    let candidate = dir.join(filename);
    if !candidate.exists() {
      return candidate;
    }
    index += 1;
  }
}

fn hex_value(byte: u8) -> Option<u8> {
  match byte {
    b'0'..=b'9' => Some(byte - b'0'),
    b'a'..=b'f' => Some(byte - b'a' + 10),
    b'A'..=b'F' => Some(byte - b'A' + 10),
    _ => None,
  }
}

fn encode_image_path(path: &str) -> String {
  let mut encoded = String::with_capacity(path.len());
  for value in path.chars() {
    if !value.is_ascii() {
      encoded.push(value);
      continue;
    }
    let byte = value as u8;
    let keep = byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'.' | b'-' | b'_' | b'~');
    if keep {
      encoded.push(value);
    } else {
      encoded.push_str(&format!("%{byte:02X}"));
    }
  }
  encoded
}

fn decode_image_path(path: &str) -> String {
  let bytes = path.as_bytes();
  let mut decoded = Vec::with_capacity(bytes.len());
  let mut index = 0;
  while index < bytes.len() {
    if bytes[index] == b'%' && index + 2 < bytes.len() {
      if let (Some(high), Some(low)) = (hex_value(bytes[index + 1]), hex_value(bytes[index + 2])) {
        decoded.push(high * 16 + low);
        index += 3;
        continue;
      }
    }
    decoded.push(bytes[index]);
    index += 1;
  }
  String::from_utf8_lossy(&decoded).into_owned()
}

/// 计算从笔记文件所在目录指向图片的 Markdown 相对路径，并对文件名做 URL 编码。
fn image_relative_path(note_path: &str, workspace_path: &str) -> Result<String, String> {
  let normalized = note_path.replace('\\', "/");
  if normalized.is_empty() {
    return Err("笔记路径为空".into());
  }
  let note = Path::new(&normalized);
  if note.is_absolute() {
    return Err("笔记路径不能是绝对路径".into());
  }
  let mut depth = 0usize;
  if let Some(parent) = note.parent() {
    for component in parent.components() {
      match component {
        Component::Normal(_) => depth += 1,
        Component::CurDir => {}
        _ => return Err("笔记路径无效".into()),
      }
    }
  }
  Ok(format!("{}{}", "../".repeat(depth), encode_image_path(workspace_path)))
}

fn is_external_image_src(src: &str) -> bool {
  let lower = src.to_ascii_lowercase();
  lower.starts_with("http://")
    || lower.starts_with("https://")
    || lower.starts_with("data:")
    || lower.starts_with("blob:")
    || lower.starts_with("asset:")
    || lower.starts_with("file:")
    || src.starts_with("//")
    || src.starts_with('/')
    || src.starts_with('\\')
    || (src.len() >= 2
      && src.as_bytes()[1] == b':'
      && src.as_bytes()[0].is_ascii_alphabetic())
}

/// 把 Markdown 里的图片 src 解析成相对笔记区根目录的 POSIX 路径。
fn workspace_image_path(note_path: &str, src: &str) -> Result<String, String> {
  let clean = src.split('#').next().unwrap_or(src);
  let clean = clean.split('?').next().unwrap_or(clean);
  let decoded = decode_image_path(clean);
  if decoded.is_empty() || is_external_image_src(&decoded) {
    return Err("只能操作笔记区内的本地图片".into());
  }

  let normalized_note = note_path.replace('\\', "/");
  if normalized_note.is_empty() {
    return Err("笔记路径为空".into());
  }
  let note = Path::new(&normalized_note);
  if note.is_absolute() {
    return Err("笔记路径不能是绝对路径".into());
  }
  let mut parts: Vec<String> = Vec::new();
  if let Some(parent) = note.parent() {
    for component in parent.components() {
      match component {
        Component::Normal(value) => parts.push(value.to_string_lossy().to_string()),
        Component::CurDir => {}
        _ => return Err("笔记路径无效".into()),
      }
    }
  }
  for part in decoded.replace('\\', "/").split('/') {
    if part.is_empty() || part == "." {
      continue;
    }
    if part == ".." {
      if parts.pop().is_none() {
        return Err("图片路径不在笔记区内".into());
      }
      continue;
    }
    parts.push(part.to_string());
  }
  if parts.is_empty() {
    return Err("图片路径为空".into());
  }
  Ok(parts.join("/"))
}

fn validate_image_name(name: &str) -> Result<String, String> {
  let name = name.trim();
  if name.is_empty() || name == "." || name == ".." || name.chars().count() > 200 {
    return Err("非法的文件名".into());
  }
  if name.chars().any(|value| {
    value.is_control()
      || matches!(
        value,
        '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
      )
  }) {
    return Err("非法的文件名".into());
  }
  if name.ends_with('.') || name.ends_with(' ') {
    return Err("非法的文件名".into());
  }
  let base = name
    .split('.')
    .next()
    .unwrap_or(name)
    .trim_end()
    .to_ascii_uppercase();
  const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
    "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
  ];
  if RESERVED.contains(&base.as_str()) {
    return Err("非法的文件名".into());
  }
  Ok(name.to_string())
}

fn strip_image_extension(name: &str, extension: &str) -> String {
  let suffix = format!(".{extension}");
  if name.len() > suffix.len() && name.to_ascii_lowercase().ends_with(&suffix) {
    name[..name.len() - suffix.len()].to_string()
  } else {
    name.to_string()
  }
}

fn save_image_bytes(
  root: &Path,
  note_path: &str,
  stamp: &str,
  extension: &str,
  bytes: &[u8],
) -> Result<SavedImage, String> {
  if bytes.is_empty() {
    return Err("图片内容为空".into());
  }
  let root = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let extension = image_extension(extension)?;
  let stamp = image_stamp(stamp)?;
  let year = &stamp[..4];
  let directory = root.join(".img").join(year);
  fs::create_dir_all(&directory).map_err(|error| format!("创建图片目录失败：{error}"))?;
  let directory =
    fs::canonicalize(&directory).map_err(|error| format!("图片目录不可访问：{error}"))?;
  if !directory.starts_with(&root) {
    return Err("图片路径不在笔记区内".into());
  }

  let target = unique_file_path(&directory, &stamp, &extension);
  let filename = target
    .file_name()
    .ok_or("图片文件名无效")?
    .to_string_lossy()
    .to_string();
  let temp = directory.join(format!(".{filename}.{}.tmp", std::process::id()));
  fs::write(&temp, bytes).map_err(|error| format!("写入图片失败：{error}"))?;
  if let Err(error) = fs::rename(&temp, &target) {
    let _ = fs::remove_file(&temp);
    return Err(format!("保存图片失败：{error}"));
  }

  let workspace_path = format!(".img/{year}/{filename}");
  Ok(SavedImage {
    path: image_relative_path(note_path, &workspace_path)?,
    workspace_path,
    id: image_sha(bytes),
    filename,
  })
}

fn rename_image_file(
  root: &Path,
  note_path: &str,
  old_src: &str,
  new_name: &str,
) -> Result<RenamedImage, String> {
  let root = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let workspace_path = workspace_image_path(note_path, old_src)?;
  let root_text = root.to_string_lossy().to_string();
  let old_absolute = safe_join(&root_text, &workspace_path)?;
  if !old_absolute.is_file() {
    return Err("图片不存在".into());
  }
  let extension = old_absolute
    .extension()
    .and_then(|value| value.to_str())
    .ok_or("无法识别图片格式")?;
  let extension = image_extension(extension)?;
  let provided = validate_image_name(new_name)?;
  let base = strip_image_extension(&provided, &extension);
  let base = validate_image_name(base.trim())?;

  let old_stem = old_absolute
    .file_stem()
    .and_then(|value| value.to_str())
    .unwrap_or_default();
  if base.eq_ignore_ascii_case(old_stem) {
    let filename = old_absolute
      .file_name()
      .and_then(|value| value.to_str())
      .ok_or("图片文件名无效")?
      .to_string();
    return Ok(RenamedImage {
      path: image_relative_path(note_path, &workspace_path)?,
      workspace_path,
      filename,
      references: Vec::new(),
    });
  }

  let parent = old_absolute.parent().ok_or("图片路径没有父目录")?;
  let parent = fs::canonicalize(parent).map_err(|error| format!("图片目录不可访问：{error}"))?;
  if !parent.starts_with(&root) {
    return Err("图片路径不在笔记区内".into());
  }
  let target = unique_file_path(&parent, &base, &extension);
  fs::rename(&old_absolute, &target).map_err(|error| format!("重命名图片失败：{error}"))?;
  let filename = target
    .file_name()
    .and_then(|value| value.to_str())
    .ok_or("图片文件名无效")?
    .to_string();
  let new_workspace_path = target
    .strip_prefix(&root)
    .map_err(|_| "图片路径不在笔记区内")?
    .to_string_lossy()
    .replace('\\', "/");
  Ok(RenamedImage {
    path: image_relative_path(note_path, &new_workspace_path)?,
    workspace_path: new_workspace_path,
    filename,
    references: Vec::new(),
  })
}

/// 只改写索引里记录的那几篇笔记，不做全盘扫描。
fn replace_image_links_in_note(
  root: &Path,
  note_path: &str,
  old_workspace: &str,
  new_workspace: &str,
) -> Result<Option<String>, String> {
  let root_text = root.to_string_lossy().to_string();
  let note_absolute = match safe_join(&root_text, note_path) {
    Ok(path) => path,
    Err(_) => return Ok(None),
  };
  if !note_absolute.is_file() {
    return Ok(None);
  }
  let old_link = image_relative_path(note_path, old_workspace)?;
  let new_link = image_relative_path(note_path, new_workspace)?;
  let old_raw = decode_image_path(&old_link);
  let new_raw = decode_image_path(&new_link);
  let mut pairs: Vec<(String, String)> = vec![(old_link.clone(), new_link.clone())];
  if old_raw != old_link {
    pairs.push((old_raw.clone(), new_raw));
  }
  let encoded_old = encode_image_path(&old_raw);
  if !pairs.iter().any(|(old, _)| old == &encoded_old) {
    pairs.push((encoded_old, new_link));
  }

  let mut content =
    fs::read_to_string(&note_absolute).map_err(|error| format!("读取笔记失败：{error}"))?;
  let mut changed = false;
  for (old, new) in pairs {
    if old != new && content.contains(&old) {
      content = content.replace(&old, &new);
      changed = true;
    }
  }
  if changed {
    fs::write(&note_absolute, content).map_err(|error| format!("更新笔记图片链接失败：{error}"))?;
  }
  Ok(Some(image_relative_path(note_path, new_workspace)?))
}

/// 轻量扫描 Markdown 里的 `![alt](src)`，只认内联图片链接，不引入正则依赖。
fn markdown_image_sources(content: &str) -> Vec<String> {
  let bytes = content.as_bytes();
  let mut sources = Vec::new();
  let mut index = 0usize;
  while index + 1 < bytes.len() {
    if bytes[index] != b'!' || bytes[index + 1] != b'[' {
      index += 1;
      continue;
    }
    // alt 文本：跳过转义字符，找到配对的 ]
    let mut cursor = index + 2;
    let mut alt_end = None;
    while cursor < bytes.len() {
      if bytes[cursor] == b'\\' {
        cursor += 2;
        continue;
      }
      if bytes[cursor] == b']' {
        alt_end = Some(cursor);
        break;
      }
      cursor += 1;
    }
    let Some(alt_end) = alt_end else { break };
    if alt_end + 1 >= bytes.len() || bytes[alt_end + 1] != b'(' {
      index = alt_end + 1;
      continue;
    }
    let destination_start = alt_end + 2;
    let Some(close_offset) = content[destination_start..].find(')') else {
      break;
    };
    let close = destination_start + close_offset;
    let destination = content[destination_start..close].trim();
    // `![alt](src "title")` 只取地址部分，兼容 <src> 写法。
    let src = destination
      .split_whitespace()
      .next()
      .unwrap_or("")
      .trim_matches(|value| value == '<' || value == '>');
    if !src.is_empty() {
      sources.push(src.to_string());
    }
    index = close + 1;
  }
  sources
}

/// 笔记移动到另一个目录后，按新目录重写正文里的本地图片链接。
/// 只处理能解析到笔记区内的图片，远程/绝对路径原样保留。
fn rewrite_note_image_links(
  root: &Path,
  old_note_path: &str,
  new_note_path: &str,
) -> Result<Vec<MovedNoteLink>, String> {
  let root_text = root.to_string_lossy().to_string();
  let absolute = safe_join(&root_text, new_note_path)?;
  let mut content =
    fs::read_to_string(&absolute).map_err(|error| format!("读取笔记失败：{error}"))?;
  let mut links: Vec<MovedNoteLink> = Vec::new();
  for src in markdown_image_sources(&content) {
    if links.iter().any(|link| link.old == src) {
      continue;
    }
    let Ok(workspace) = workspace_image_path(old_note_path, &src) else {
      continue;
    };
    let Ok(new_link) = image_relative_path(new_note_path, &workspace) else {
      continue;
    };
    links.push(MovedNoteLink {
      old: src,
      new: new_link,
      workspace,
    });
  }
  let mut replaced = false;
  // 长链接先替换，避免 `a.png` 把 `a.png2` 这类前缀改坏。
  let mut ordered: Vec<&MovedNoteLink> = links
    .iter()
    .filter(|link| link.old != link.new)
    .collect();
  ordered.sort_by(|left, right| right.old.len().cmp(&left.old.len()));
  for link in ordered {
    if content.contains(&link.old) {
      content = content.replace(&link.old, &link.new);
      replaced = true;
    }
  }
  if replaced {
    fs::write(&absolute, content).map_err(|error| format!("更新笔记图片链接失败：{error}"))?;
  }
  Ok(links)
}

/// 把笔记区加入 asset 协议作用域，编辑器里的相对图片才能显示。
fn allow_notebook_assets(app: &tauri::AppHandle, root: &Path) {
  let scope = app.asset_protocol_scope();
  if let Err(error) = scope.allow_directory(root, true) {
    log::warn!("允许笔记区资源目录失败：{error}");
  }
  if let Err(error) = scope.allow_directory(root.join(".img"), true) {
    log::warn!("允许 .img 资源目录失败：{error}");
  }
}

#[tauri::command]
fn pick_folder() -> Option<String> {
  rfd::FileDialog::new()
    .set_title("选择笔记区")
    .pick_folder()
    .map(|path| path.to_string_lossy().to_string())
}

#[tauri::command]
fn open_notebook(app: tauri::AppHandle) -> Result<Option<NotebookData>, String> {
  let Some(folder) = rfd::FileDialog::new()
    .set_title("打开笔记区")
    .pick_folder()
  else {
    return Ok(None);
  };
  let data = notebook_data(&folder)?;
  allow_notebook_assets(&app, Path::new(&data.root));
  Ok(Some(data))
}

/// 打开单个 Markdown 文件（独立文件模式）。
/// 不扫描目录、不写 meta/image 索引，点取消返回 None。
#[tauri::command]
fn open_markdown_file(app: tauri::AppHandle) -> Result<Option<OpenedMarkdownFile>, String> {
  let Some(file) = rfd::FileDialog::new()
    .set_title("打开 Markdown 文件")
    .add_filter("Markdown", &["md", "markdown"])
    .pick_file()
  else {
    return Ok(None);
  };
  let content = read_markdown_file_at(&file)?;
  // 独立文件里的相对图片也要能通过 asset 协议显示。
  if let Some(parent) = file.parent() {
    let scope = app.asset_protocol_scope();
    if let Err(error) = scope.allow_directory(parent, true) {
      log::warn!("允许独立文件资源目录失败：{error}");
    }
  }
  let name = file
    .file_name()
    .and_then(|value| value.to_str())
    .unwrap_or_default()
    .to_string();
  Ok(Some(OpenedMarkdownFile {
    path: file.to_string_lossy().to_string(),
    name,
    content,
  }))
}

fn read_markdown_file_at(path: &Path) -> Result<String, String> {
  if !is_markdown_file(path) {
    return Err("只能打开 .md / .markdown 文件".into());
  }
  fs::read_to_string(path).map_err(|error| format!("读取文件失败：{error}"))
}

#[tauri::command]
fn read_markdown_file(path: String) -> Result<String, String> {
  read_markdown_file_at(Path::new(&path))
}

#[tauri::command]
fn write_markdown_file(path: String, content: String) -> Result<(), String> {
  let target = PathBuf::from(&path);
  if !is_markdown_file(&target) {
    return Err("只能保存 .md / .markdown 文件".into());
  }
  if !target.is_file() {
    return Err("文件不存在或已被移动".into());
  }
  fs::write(&target, content).map_err(|error| format!("保存文件失败：{error}"))
}


#[tauri::command]
fn create_notebook(
  app: tauri::AppHandle,
  parent: String,
  name: String,
) -> Result<NotebookData, String> {
  check_name(&name)?;
  let parent_path =
    fs::canonicalize(&parent).map_err(|error| format!("父目录不可访问：{error}"))?;
  let target = parent_path.join(name.trim());
  if target.exists() {
    return Err("同名文件夹已存在".into());
  }
  fs::create_dir(&target).map_err(|error| format!("新建笔记区失败：{error}"))?;
  let data = notebook_data(&target)?;
  allow_notebook_assets(&app, Path::new(&data.root));
  Ok(data)
}

#[tauri::command]
fn scan_notebook(app: tauri::AppHandle, root: String) -> Result<NotebookData, String> {
  let data = notebook_data(Path::new(&root))?;
  allow_notebook_assets(&app, Path::new(&data.root));
  Ok(data)
}

#[tauri::command]
fn save_notebook_image(
  app: tauri::AppHandle,
  root: String,
  note_path: String,
  stamp: String,
  extension: String,
  data: String,
) -> Result<SavedImage, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let bytes = BASE64
    .decode(data.as_bytes())
    .map_err(|error| format!("图片数据无效：{error}"))?;
  let saved = save_image_bytes(&root_path, &note_path, &stamp, &extension, &bytes)?;
  if let Err(error) = image_index::register(
    &root_path,
    &note_path,
    &saved.workspace_path,
    &saved.filename,
    &saved.id,
    &saved.path,
  ) {
    log::warn!("写入图片索引失败：{error}");
  }
  allow_notebook_assets(&app, &root_path);
  Ok(saved)
}

#[tauri::command]
fn pick_notebook_image(
  app: tauri::AppHandle,
  root: String,
  note_path: String,
  stamp: String,
) -> Result<Option<SavedImage>, String> {
  let Some(source) = rfd::FileDialog::new()
    .set_title("插入图片")
    .add_filter(
      "图片",
      &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"],
    )
    .pick_file()
  else {
    return Ok(None);
  };
  let extension = source
    .extension()
    .and_then(|value| value.to_str())
    .ok_or("无法识别图片格式")?;
  let bytes = fs::read(&source).map_err(|error| format!("读取图片失败：{error}"))?;
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let saved = save_image_bytes(&root_path, &note_path, &stamp, extension, &bytes)?;
  if let Err(error) = image_index::register(
    &root_path,
    &note_path,
    &saved.workspace_path,
    &saved.filename,
    &saved.id,
    &saved.path,
  ) {
    log::warn!("写入图片索引失败：{error}");
  }
  allow_notebook_assets(&app, &root_path);
  Ok(Some(saved))
}

#[tauri::command]
fn rename_notebook_image(
  root: String,
  note_path: String,
  src: String,
  new_name: String,
) -> Result<RenamedImage, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let old_workspace = workspace_image_path(&note_path, &src)?;
  let references = image_index::references_for_path(&root_path, &old_workspace).unwrap_or_default();
  let mut renamed = rename_image_file(&root_path, &note_path, &src, &new_name)?;

  let mut links: Vec<(String, String)> = Vec::new();
  let mut updated_references: Vec<RenamedReference> = Vec::new();
  for reference in references {
    let old_link = reference.link.clone();
    if reference.note == note_path {
      // 当前笔记由前端立即改节点并自动保存，避免和编辑器缓冲区互相覆盖。
      if let Ok(link) = image_relative_path(&reference.note, &renamed.workspace_path) {
        links.push((reference.note.clone(), link.clone()));
        updated_references.push(RenamedReference {
          note: reference.note,
          old_link,
          new_link: link,
        });
      }
      continue;
    }
    if let Ok(Some(link)) = replace_image_links_in_note(
      &root_path,
      &reference.note,
      &old_workspace,
      &renamed.workspace_path,
    ) {
      links.push((reference.note.clone(), link.clone()));
      updated_references.push(RenamedReference {
        note: reference.note,
        old_link,
        new_link: link,
      });
    }
  }
  renamed.references = updated_references;
  match image_index::apply_rename(
    &root_path,
    &old_workspace,
    &renamed.workspace_path,
    &renamed.filename,
    &links,
  ) {
    Ok(true) => {}
    Ok(false) => log::warn!("重命名图片 {} 时索引里没有对应记录", old_workspace),
    Err(error) => log::warn!("更新图片索引失败：{error}"),
  }
  Ok(renamed)
}

#[tauri::command]
fn copy_notebook_image(
  app: tauri::AppHandle,
  root: String,
  note_path: String,
  src: String,
) -> Result<(), String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let workspace_path = workspace_image_path(&note_path, &src)?;
  let root_text = root_path.to_string_lossy().to_string();
  let absolute = safe_join(&root_text, &workspace_path)?;
  if let Some(extension) = absolute.extension().and_then(|value| value.to_str()) {
    if matches!(extension.to_ascii_lowercase().as_str(), "svg" | "avif") {
      return Err("该图片格式不支持复制".into());
    }
  }
  let decoded = image::open(&absolute).map_err(|error| format!("读取图片失败：{error}"))?;
  let rgba = decoded.to_rgba8();
  let (width, height) = rgba.dimensions();
  let image = tauri::image::Image::new(rgba.as_raw(), width, height);
  app
    .clipboard()
    .write_image(&image)
    .map_err(|error| format!("复制图片失败：{error}"))?;
  Ok(())
}

#[tauri::command]
fn update_image_references(
  root: String,
  note_path: String,
  srcs: Vec<String>,
) -> Result<(), String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let mut links: Vec<(String, String)> = Vec::new();
  for src in srcs {
    let Ok(workspace_path) = workspace_image_path(&note_path, &src) else {
      continue;
    };
    if let Some(existing) = links
      .iter_mut()
      .find(|(path, _)| path == &workspace_path)
    {
      existing.1 = src;
    } else {
      links.push((workspace_path, src));
    }
  }
  image_index::sync_references(&root_path, &note_path, &links)
}

#[tauri::command]
fn read_workspace_file(root: String, path: String) -> Result<String, String> {
  let absolute = safe_join(&root, &path)?;
  fs::read_to_string(absolute).map_err(|error| format!("读取失败：{error}"))
}

#[tauri::command]
fn write_workspace_file(root: String, path: String, content: String) -> Result<(), String> {
  if path.contains("..") {
    return Err("路径不能包含 ..".into());
  }
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let target = root_path.join(&path);
  let parent = target.parent().ok_or("路径没有父目录")?;
  fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
  let canonical_parent =
    fs::canonicalize(parent).map_err(|error| format!("目录不可访问：{error}"))?;
  if !canonical_parent.starts_with(&root_path) {
    return Err("路径不在当前笔记区内".into());
  }
  fs::write(&target, content).map_err(|error| format!("写入失败：{error}"))
}

/// 列出笔记区里某个子目录下的文件（只返回文件名，不递归）。目录不存在时返回空列表。
#[tauri::command]
fn list_workspace_files(root: String, dir: String) -> Result<Vec<String>, String> {
  let absolute = safe_join(&root, &dir)?;
  if !absolute.is_dir() {
    return Ok(Vec::new());
  }
  let mut names = Vec::new();
  for entry in fs::read_dir(&absolute).map_err(|error| format!("读取目录失败：{error}"))? {
    let entry = entry.map_err(|error| format!("读取目录失败：{error}"))?;
    if !entry.file_type().map(|kind| kind.is_file()).unwrap_or(false) {
      continue;
    }
    let name = entry.file_name().to_string_lossy().to_string();
    if name.to_lowercase().ends_with(".md") {
      names.push(name);
    }
  }
  names.sort_by(|left, right| left.to_lowercase().cmp(&right.to_lowercase()));
  Ok(names)
}

#[tauri::command]
fn read_note(root: String, path: String) -> Result<String, String> {
  let absolute = safe_join(&root, &path)?;
  fs::read_to_string(absolute).map_err(|error| format!("读取失败：{error}"))
}

#[tauri::command]
fn write_note(root: String, path: String, content: String) -> Result<(), String> {
  let absolute = safe_join(&root, &path)?;
  fs::write(absolute, content).map_err(|error| format!("保存失败：{error}"))
}

#[tauri::command]
fn create_note(root: String, parent: String, name: String) -> Result<NotebookEntry, String> {
  check_name(&name)?;
  let parent_path = safe_join(&root, &parent)?;
  if !parent_path.is_dir() {
    return Err("目标不是文件夹".into());
  }
  let mut filename = name.trim().to_string();
  if !is_note_file(Path::new(&filename)) {
    filename.push_str(".md");
  }
  let target = parent_path.join(&filename);
  if target.exists() {
    return Err("同名文件已存在".into());
  }
  fs::write(&target, "").map_err(|error| format!("新建笔记失败：{error}"))?;
  Ok(entry_for(&target, Path::new(&root), "note"))
}

#[tauri::command]
fn create_folder(root: String, parent: String, name: String) -> Result<NotebookEntry, String> {
  check_name(&name)?;
  let parent_path = safe_join(&root, &parent)?;
  if !parent_path.is_dir() {
    return Err("目标不是文件夹".into());
  }
  let target = parent_path.join(name.trim());
  if target.exists() {
    return Err("同名文件夹已存在".into());
  }
  fs::create_dir(&target).map_err(|error| format!("新建文件夹失败：{error}"))?;
  Ok(entry_for(&target, Path::new(&root), "folder"))
}

#[tauri::command]
fn rename_entry(root: String, path: String, name: String) -> Result<NotebookEntry, String> {
  check_name(&name)?;
  let source = safe_join(&root, &path)?;
  let parent = source.parent().ok_or("路径没有父目录")?;
  let mut target_name = name.trim().to_string();
  // 没写扩展名时沿用原扩展名；任意格式文件改全名时不要重复追加。
  if source.is_file() && Path::new(&target_name).extension().is_none() {
    if let Some(extension) = source.extension().and_then(|value| value.to_str()) {
      target_name.push('.');
      target_name.push_str(extension);
    }
  }
  let target = parent.join(&target_name);
  if target.exists() {
    return Err("同名文件或文件夹已存在".into());
  }
  let kind = if source.is_dir() {
    "folder"
  } else if is_note_file(&target) {
    "note"
  } else {
    "file"
  };
  fs::rename(&source, &target).map_err(|error| format!("重命名失败：{error}"))?;
  Ok(entry_for(&target, Path::new(&root), kind))
}

fn collect_note_files(current: &Path, result: &mut Vec<PathBuf>) -> Result<(), String> {
  let directory = fs::read_dir(current).map_err(|error| format!("读取目录失败：{error}"))?;
  for item in directory {
    let path = item
      .map_err(|error| format!("读取目录项失败：{error}"))?
      .path();
    if path.is_dir() {
      collect_note_files(&path, result)?;
    } else if path.is_file() {
      result.push(path);
    }
  }
  Ok(())
}

#[tauri::command]
fn move_folder(
  root: String,
  path: String,
  target_folder: String,
) -> Result<MovedFolder, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let source = safe_join(&root, &path)?;
  if !source.is_dir() {
    return Err("只能拖动文件夹".into());
  }
  let target_directory = safe_join(&root, &target_folder)?;
  if !target_directory.is_dir() {
    return Err("目标不是文件夹".into());
  }
  if target_directory == source || target_directory.starts_with(&source) {
    return Err("不能把文件夹移动到它自己或子文件夹里".into());
  }
  let folder_name = source
    .file_name()
    .ok_or("文件夹没有名称")?
    .to_os_string();
  let target = target_directory.join(folder_name);
  let old_folder_path = path.replace('\\', "/");
  if target == source {
    return Ok(MovedFolder {
      entry: entry_for(&source, &root_path, "folder"),
      notes: Vec::new(),
    });
  }
  if target.exists() {
    return Err("目标文件夹已有同名文件夹".into());
  }

  fs::rename(&source, &target).map_err(|error| format!("移动文件夹失败：{error}"))?;
  let new_folder_path = target
    .strip_prefix(&root_path)
    .map_err(|_| "目标路径不在笔记区内".to_string())?
    .to_string_lossy()
    .replace('\\', "/");

  let mut files = Vec::new();
  if let Err(error) = collect_note_files(&target, &mut files) {
    log::warn!("移动文件夹后读取内容失败：{error}");
  }
  let mut notes = Vec::new();
  for file in files {
    if !is_note_file(&file) {
      continue;
    }
    let relative = match file.strip_prefix(&target) {
      Ok(value) => value.to_string_lossy().replace('\\', "/"),
      Err(_) => continue,
    };
    let old_note_path = format!("{old_folder_path}/{relative}");
    let new_note_path = format!("{new_folder_path}/{relative}");
    let mut links = Vec::new();
    if is_markdown_file(&file) {
      match rewrite_note_image_links(&root_path, &old_note_path, &new_note_path) {
        Ok(moved) => {
          let pairs: Vec<(String, String)> = moved
            .iter()
            .map(|link| (link.workspace.clone(), link.new.clone()))
            .collect();
          if let Err(error) = image_index::move_note_references(
            &root_path,
            &old_note_path,
            &new_note_path,
            &pairs,
          ) {
            log::warn!("移动文件夹后同步图片索引失败：{error}");
          }
          links = moved;
        }
        Err(error) => log::warn!("移动文件夹后更新图片链接失败：{error}"),
      }
    }
    notes.push(MovedFolderNote {
      old_path: old_note_path,
      new_path: new_note_path,
      links,
    });
  }

  Ok(MovedFolder {
    entry: entry_for(&target, &root_path, "folder"),
    notes,
  })
}

fn remove_folder_ids_in(current: &Path) -> u32 {
  let Ok(directory) = fs::read_dir(current) else {
    return 0;
  };
  let mut removed = 0;
  for item in directory.flatten() {
    let path = item.path();
    let name = item.file_name().to_string_lossy().to_string();
    if path.is_dir() {
      if name.starts_with('.') || name == "node_modules" || name == "target" {
        continue;
      }
      removed += remove_folder_ids_in(&path);
    } else if name == ".mdynote-id" && fs::remove_file(&path).is_ok() {
      removed += 1;
    }
  }
  removed
}

#[tauri::command]
fn remove_folder_ids(root: String) -> Result<u32, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  Ok(remove_folder_ids_in(&root_path))
}

#[tauri::command]
fn move_entry(root: String, path: String, target_folder: String) -> Result<MovedNote, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let source = safe_join(&root, &path)?;
  if !source.is_file() {
    return Err("只能拖动笔记文件".into());
  }
  let target_directory = safe_join(&root, &target_folder)?;
  if !target_directory.is_dir() {
    return Err("目标不是文件夹".into());
  }
  let file_name = source
    .file_name()
    .ok_or("路径没有文件名")?
    .to_os_string();
  let target = target_directory.join(file_name);
  let old_note_path = path.replace('\\', "/");
  if target == source {
    return Ok(MovedNote {
      entry: entry_for(&source, &root_path, "note"),
      links: Vec::new(),
    });
  }
  if target.exists() {
    return Err("目标文件夹已有同名文件".into());
  }

  fs::rename(&source, &target).map_err(|error| format!("移动失败：{error}"))?;
  let new_note_path = target
    .strip_prefix(&root_path)
    .map_err(|_| "目标路径不在笔记区内".to_string())?
    .to_string_lossy()
    .replace('\\', "/");

  let mut links = Vec::new();
  let markdown = is_markdown_file(&target);
  if markdown {
    match rewrite_note_image_links(&root_path, &old_note_path, &new_note_path) {
      Ok(moved) => links = moved,
      Err(error) => {
        // 正文改写失败时回滚移动，避免笔记和图片链接处于不一致状态。
        let _ = fs::rename(&target, &source);
        return Err(format!("移动后更新图片链接失败：{error}"));
      }
    }
    // 即使正文没有需要改写的链接，索引里的引用路径也要跟着笔记走。
    let pairs: Vec<(String, String)> = links
      .iter()
      .map(|link| (link.workspace.clone(), link.new.clone()))
      .collect();
    if let Err(error) =
      image_index::move_note_references(&root_path, &old_note_path, &new_note_path, &pairs)
    {
      log::warn!("移动笔记后同步图片索引失败：{error}");
    }
  }

  Ok(MovedNote {
    entry: entry_for(&target, &root_path, "note"),
    links,
  })
}

/// 启动页完成使命：按上次记忆的尺寸设置主窗口，再显示并聚焦。
#[tauri::command]
fn reveal_main(
  app: tauri::AppHandle,
  width: Option<f64>,
  height: Option<f64>,
) -> Result<(), String> {
  if let Some(main) = app.get_webview_window("main") {
    if let (Some(width), Some(height)) = (width, height) {
      // 小于窗口最小尺寸的值忽略，避免旧数据把窗口撑坏。
      if width >= 900.0 && height >= 600.0 {
        let _ = main.set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)));
      }
    }
    main.show().map_err(|error| error.to_string())?;
    let _ = main.set_focus();
  }
  Ok(())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
  app.exit(0);
}

#[tauri::command]
fn delete_entry(root: String, path: String) -> Result<(), String> {
  let absolute = safe_join(&root, &path)?;
  trash::delete(&absolute).map_err(|error| format!("移动到回收站失败：{error}"))
}

/// 笔记文件的修改时间（毫秒），用于保存前检测外部修改（Syncthing 等）。
#[tauri::command]
fn note_modified(root: String, path: String) -> Result<u64, String> {
  let absolute = safe_join(&root, &path)?;
  let metadata = fs::metadata(&absolute).map_err(|error| format!("读取文件信息失败：{error}"))?;
  Ok(millis(metadata.modified()))
}

/// 笔记文件内容的 SHA-256（十六进制）。保存前用它判断内容是否真的被外部改过。
#[tauri::command]
fn note_hash(root: String, path: String) -> Result<String, String> {
  use sha2::{Digest, Sha256};
  let absolute = safe_join(&root, &path)?;
  let bytes = fs::read(&absolute).map_err(|error| format!("读取文件失败：{error}"))?;
  // 统一行尾再哈希：只有换行符不同（CRLF ↔ LF）不算内容冲突
  let mut normalized = Vec::with_capacity(bytes.len());
  let mut index = 0;
  while index < bytes.len() {
    if bytes[index] == b'\r' && bytes.get(index + 1) == Some(&b'\n') {
      index += 1;
      continue;
    }
    normalized.push(bytes[index]);
    index += 1;
  }
  let mut hasher = Sha256::new();
  hasher.update(&normalized);
  Ok(format!("{:x}", hasher.finalize()))
}

/// 用系统默认浏览器打开外部链接。只接受 http/https，避免把任意字符串交给系统。
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
  let value = url.trim();
  if !(value.starts_with("http://") || value.starts_with("https://")) {
    return Err("只支持 http/https 链接".into());
  }
  if value.len() > 4096 || value.chars().any(|c| c.is_control() || c == '"') {
    return Err("链接不合法".into());
  }
  #[cfg(target_os = "windows")]
  {
    // ShellExecute 的常用入口；路径作为独立参数传入，不经过 cmd 解析。
    std::process::Command::new("rundll32")
      .arg("url.dll,FileProtocolHandler")
      .arg(value)
      .spawn()
      .map_err(|error| format!("打开浏览器失败：{error}"))?;
  }
  #[cfg(target_os = "linux")]
  {
    std::process::Command::new("xdg-open")
      .arg(value)
      .spawn()
      .map_err(|error| format!("打开浏览器失败：{error}"))?;
  }
  Ok(())
}

#[tauri::command]
fn reveal_path(root: String, path: String) -> Result<(), String> {
  let absolute = safe_join(&root, &path)?;
  #[cfg(target_os = "windows")]
  {
    // /select, 会让 Explorer 打开父目录并选中目标。
    // 对文件夹来说也会打开其父目录并高亮该文件夹。
    // 路径必须作为独立参数，不能拼成 /select,<path>。
    // 否则含空格的路径会被整体加引号，Explorer 解析失败后会退回默认文件夹。
    // 同时去掉 canonicalize 产生的 \\?\ 前缀，Explorer 不认这种路径。
    std::process::Command::new("explorer")
      .arg("/select,")
      .arg(explorer_path(&absolute))
      .spawn()
      .map_err(|error| format!("打开资源管理器失败：{error}"))?;
  }
  #[cfg(target_os = "linux")]
  {
    let target = absolute.parent().unwrap_or(&absolute);
    std::process::Command::new("xdg-open")
      .arg(target)
      .spawn()
      .map_err(|error| format!("打开文件管理器失败：{error}"))?;
  }
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "windows")]
  migrate_app_data_dir();
  tauri::Builder::default()
    .plugin(tauri_plugin_clipboard_manager::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      pick_folder,
      open_notebook,
      open_markdown_file,
      read_markdown_file,
      write_markdown_file,
      create_notebook,
      scan_notebook,
      read_note,
      write_note,
      read_workspace_file,
      write_workspace_file,
      save_notebook_image,
      pick_notebook_image,
      rename_notebook_image,
      copy_notebook_image,
      update_image_references,
      create_note,
      create_folder,
      rename_entry,
      move_entry,
      move_folder,
      remove_folder_ids,
      delete_entry,
      reveal_main,
      exit_app,
      reveal_path,
      open_external_url,
      note_modified,
      note_hash,
      list_workspace_files
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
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
    let path = std::env::temp_dir().join(format!("mdynote-test-{stamp}"));
    fs::create_dir_all(&path).unwrap();
    path
  }

  #[test]
  fn reports_note_modified_time() {
    let root = temp_dir();
    let note = root.join("时间.md");
    fs::write(&note, "内容").unwrap();
    let value = note_modified(root.to_string_lossy().to_string(), "时间.md".into()).unwrap();
    assert!(value > 0);
    // 不存在的文件要报错（前端会吞掉并当作“无法比对”）
    assert!(note_modified(root.to_string_lossy().to_string(), "没有.md".into()).is_err());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn lists_workspace_files_in_dir() {
    let root = temp_dir();
    fs::create_dir_all(root.join(".mdynote").join("mold")).unwrap();
    fs::write(root.join(".mdynote").join("mold").join("b.md"), "b").unwrap();
    fs::write(root.join(".mdynote").join("mold").join("a.md"), "a").unwrap();
    fs::write(root.join(".mdynote").join("mold").join("x.txt"), "x").unwrap();
    let names = list_workspace_files(
      root.to_string_lossy().to_string(),
      ".mdynote/mold".into(),
    )
    .unwrap();
    assert_eq!(names, vec!["a.md", "b.md"]);
    let empty = list_workspace_files(
      root.to_string_lossy().to_string(),
      ".mdynote/none".into(),
    )
    .unwrap();
    assert!(empty.is_empty());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn hashes_note_content() {
    let root = temp_dir();
    let note = root.join("哈希.md");
    fs::write(&note, "内容一").unwrap();
    let first = note_hash(root.to_string_lossy().to_string(), "哈希.md".into()).unwrap();
    assert_eq!(first.len(), 64);
    // 内容不变 → 哈希不变；只改 mtime 不影响
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(&note, "内容一").unwrap();
    let same = note_hash(root.to_string_lossy().to_string(), "哈希.md".into()).unwrap();
    assert_eq!(first, same);
    // 只有换行符不同（CRLF vs LF）不算内容变化
    fs::write(&note, "内容一\r\n第二行\r\n").unwrap();
    let crlf = note_hash(root.to_string_lossy().to_string(), "哈希.md".into()).unwrap();
    fs::write(&note, "内容一\n第二行\n").unwrap();
    let lf = note_hash(root.to_string_lossy().to_string(), "哈希.md".into()).unwrap();
    assert_eq!(crlf, lf);
    // 内容变了 → 哈希变化
    fs::write(&note, "内容二").unwrap();
    let changed = note_hash(root.to_string_lossy().to_string(), "哈希.md".into()).unwrap();
    assert_ne!(first, changed);
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn scans_notes_and_writes_files() {
    let root = temp_dir();
    let note = root.join("第一篇.md");
    fs::write(
      &note,
      "---\ntitle: 颜色与字号\nid: note-1\n---\n\n正文",
    )
    .unwrap();
    fs::create_dir_all(root.join("随笔")).unwrap();
    fs::write(root.join("随笔/.mdynote-id"), "folder-1").unwrap();

    let data = notebook_data(&root).unwrap();
    assert!(data.entries.iter().any(|entry| entry.kind == "folder"));
    assert_eq!(
      data.entries
        .iter()
        .find(|entry| entry.path == "随笔")
        .and_then(|entry| entry.id.as_deref()),
      Some("folder-1")
    );
    assert_eq!(
      data.entries
        .iter()
        .find(|entry| entry.path == "第一篇.md")
        .and_then(|entry| entry.id.as_deref()),
      Some("note-1")
    );
    let entry = data
      .entries
      .iter()
      .find(|entry| entry.kind == "note")
      .unwrap();
    assert_eq!(entry.title, "颜色与字号");

    fs::write(root.join("资料.json"), "{\"a\":1}").unwrap();
    let data = notebook_data(&root).unwrap();
    let asset = data
      .entries
      .iter()
      .find(|entry| entry.path == "资料.json")
      .unwrap();
    assert_eq!(asset.kind, "file");
    assert_eq!(asset.title, "资料.json");

    fs::write(root.join(".stignore"), "ignore").unwrap();
    fs::write(root.join(".hidden.md"), "# hidden").unwrap();
    fs::create_dir_all(root.join(".hidden-dir")).unwrap();
    fs::write(root.join(".hidden-dir/inside.md"), "# inside").unwrap();
    let data = notebook_data(&root).unwrap();
    for hidden in [".stignore", ".hidden.md", ".hidden-dir", ".hidden-dir/inside.md"] {
      assert!(
        data.entries.iter().all(|entry| entry.path != hidden),
        "隐藏文件/文件夹不应进入文件树：{hidden}"
      );
    }

    let root_text = root.to_string_lossy().to_string();
    let created = create_note(root_text.clone(), "".into(), "新笔记".into()).unwrap();
    assert_eq!(created.kind, "note");
    assert!(root.join("新笔记.md").exists());

    write_note(root_text.clone(), created.path.clone(), "hello".into()).unwrap();
    assert_eq!(fs::read_to_string(root.join("新笔记.md")).unwrap(), "hello");

    let renamed = rename_entry(root_text, created.path, "改名".into()).unwrap();
    assert!(root.join("改名.md").exists());
    assert_eq!(renamed.title, "改名");

    let root_text = root.to_string_lossy().to_string();
    let renamed_asset = rename_entry(root_text, "资料.json".into(), "资料改.json".into()).unwrap();
    assert_eq!(renamed_asset.kind, "file");
    assert!(root.join("资料改.json").exists());
    assert!(!root.join("资料改.json.json").exists());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn removes_folder_id_markers_recursively() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a/b")).unwrap();
    fs::create_dir_all(root.join("c")).unwrap();
    fs::write(root.join("a/.mdynote-id"), "a").unwrap();
    fs::write(root.join("a/b/.mdynote-id"), "b").unwrap();
    fs::write(root.join("c/.mdynote-id"), "c").unwrap();
    fs::write(root.join("a/b/note.md"), "# note").unwrap();

    assert_eq!(remove_folder_ids_in(&root), 3);
    assert!(!root.join("a/.mdynote-id").exists());
    assert!(!root.join("a/b/.mdynote-id").exists());
    assert!(!root.join("c/.mdynote-id").exists());
    assert!(root.join("a/b/note.md").exists());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn moves_folders_and_rewrites_note_image_links() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a/sub")).unwrap();
    fs::create_dir_all(root.join("b")).unwrap();
    fs::write(
      root.join("a/sub/note.md"),
      "![x](../../.img/2026/x.png)\n",
    )
    .unwrap();

    let root_text = root.to_string_lossy().to_string();
    let moved = move_folder(root_text.clone(), "a".into(), "b".into()).unwrap();
    assert_eq!(moved.entry.path, "b/a");
    assert_eq!(moved.notes.len(), 1);
    assert_eq!(moved.notes[0].old_path, "a/sub/note.md");
    assert_eq!(moved.notes[0].new_path, "b/a/sub/note.md");
    assert_eq!(moved.notes[0].links.len(), 1);
    assert_eq!(
      fs::read_to_string(root.join("b/a/sub/note.md")).unwrap(),
      "![x](../../../.img/2026/x.png)\n"
    );

    let error = move_folder(root_text.clone(), "b/a".into(), "b/a/sub".into()).unwrap_err();
    assert_eq!(error, "不能把文件夹移动到它自己或子文件夹里");

    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn saves_images_with_timestamp_names_in_year_folder() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a/b")).unwrap();
    let bytes = b"fake-png-bytes";

    let first = save_image_bytes(&root, "a/b/note.md", "20261129101421", "png", bytes).unwrap();
    assert_eq!(first.workspace_path, ".img/2026/20261129101421.png");
    assert_eq!(
      first.path,
      "../../.img/2026/20261129101421.png",
      "嵌套笔记应使用 ../../ 指到 .img"
    );
    assert!(root.join(&first.workspace_path).exists());

    let second = save_image_bytes(&root, "a/b/note.md", "20261129101421", "png", bytes).unwrap();
    assert_eq!(
      second.workspace_path,
      ".img/2026/20261129101421 (1).png",
      "同一秒重复保存应追加 Windows 风格序号"
    );

    let root_note = save_image_bytes(&root, "note.md", "20261129101422", "PNG", b"other").unwrap();
    assert_eq!(root_note.path, ".img/2026/20261129101422.png");

    assert!(save_image_bytes(&root, "note.md", "2026112910142", "png", b"nope").is_err());
    assert!(save_image_bytes(&root, "note.md", "20261129101421", "exe", b"nope").is_err());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn rename_updates_only_indexed_reference_notes() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a")).unwrap();
    fs::create_dir_all(root.join("b")).unwrap();
    let saved = save_image_bytes(&root, "a/note.md", "20261129101421", "png", b"x").unwrap();
    let link_a = image_relative_path("a/note.md", &saved.workspace_path).unwrap();
    let link_b = image_relative_path("b/note.md", &saved.workspace_path).unwrap();
    fs::write(root.join("a/note.md"), format!("![x]({link_a})")).unwrap();
    fs::write(root.join("b/note.md"), format!("![x]({link_b})")).unwrap();
    image_index::register(
      &root,
      "a/note.md",
      &saved.workspace_path,
      &saved.filename,
      &saved.id,
      &link_a,
    )
    .unwrap();
    image_index::register(
      &root,
      "b/note.md",
      &saved.workspace_path,
      &saved.filename,
      &saved.id,
      &link_b,
    )
    .unwrap();

    let root_text = root.to_string_lossy().to_string();
    let renamed =
      rename_notebook_image(root_text, "a/note.md".into(), link_a.clone(), "renamed".into())
        .unwrap();
    assert!(fs::read_to_string(root.join("a/note.md"))
      .unwrap()
      .contains(&link_a));
    let new_b = image_relative_path("b/note.md", &renamed.workspace_path).unwrap();
    assert_eq!(
      fs::read_to_string(root.join("b/note.md")).unwrap(),
      format!("![x]({new_b})")
    );
    let index = image_index::load(&root).unwrap();
    assert_eq!(index.images[0].path, renamed.workspace_path);
    assert!(index.images[0]
      .references
      .iter()
      .any(|reference| reference.note == "a/note.md" && reference.link == renamed.path));
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn renames_image_file_and_handles_duplicates_and_invalid_names() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a/b")).unwrap();
    let first = save_image_bytes(&root, "a/b/note.md", "20261129101421", "png", b"first").unwrap();
    let second = save_image_bytes(&root, "a/b/note.md", "20261129101422", "png", b"second").unwrap();

    let renamed =
      rename_image_file(&root, "a/b/note.md", &first.path, "封面").unwrap();
    assert_eq!(renamed.filename, "封面.png");
    assert_eq!(renamed.workspace_path, ".img/2026/封面.png");
    assert!(renamed.path.ends_with(".img/2026/封面.png"));
    assert!(decode_image_path(&renamed.path).ends_with(".img/2026/封面.png"));
    assert!(root.join(&renamed.workspace_path).exists());
    assert!(!root.join(&first.workspace_path).exists());

    let duplicate =
      rename_image_file(&root, "a/b/note.md", &second.path, "封面").unwrap();
    assert_eq!(duplicate.filename, "封面 (1).png");
    assert!(root.join(&duplicate.workspace_path).exists());

    let same = rename_image_file(&root, "a/b/note.md", &renamed.path, "封面").unwrap();
    assert_eq!(same.filename, "封面.png");

    for invalid in ["CON", "a/b", "foo.", "foo?"] {
      let error = rename_image_file(&root, "a/b/note.md", &renamed.path, invalid).unwrap_err();
      assert_eq!(error, "非法的文件名", "应拒绝文件名：{invalid}");
    }
    assert!(rename_image_file(&root, "a/b/note.md", "https://x/a.png", "x").is_err());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn recognises_markdown_extensions_for_standalone_files() {
    assert!(is_markdown_file(Path::new("note.md")));
    assert!(is_markdown_file(Path::new("NOTE.MARKDOWN")));
    assert!(!is_markdown_file(Path::new("note.txt")));
    assert!(!is_markdown_file(Path::new("note.mdx")));
    assert!(!is_markdown_file(Path::new("note")));
  }

  #[test]
  fn reads_and_writes_standalone_markdown_files() {
    let root = temp_dir();
    let file = root.join("独立文件.md");
    fs::write(&file, "# 原标题\n").unwrap();

    assert_eq!(read_markdown_file_at(&file).unwrap(), "# 原标题\n");
    assert_eq!(
      read_markdown_file(file.to_string_lossy().to_string()).unwrap(),
      "# 原标题\n"
    );
    write_markdown_file(file.to_string_lossy().to_string(), "# 新标题\n".into()).unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), "# 新标题\n");

    let txt = root.join("note.txt");
    fs::write(&txt, "plain").unwrap();
    assert!(read_markdown_file_at(&txt).is_err());
    assert!(write_markdown_file(txt.to_string_lossy().to_string(), "x".into()).is_err());
    assert!(write_markdown_file(
      root.join("missing.md").to_string_lossy().to_string(),
      "x".into()
    )
    .is_err());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn moves_note_and_rewrites_image_links_and_index() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a")).unwrap();
    fs::create_dir_all(root.join("b/c")).unwrap();
    let saved = save_image_bytes(&root, "a/note.md", "20261129101421", "png", b"x").unwrap();
    fs::write(
      root.join("a/note.md"),
      format!("# 移动测试\n\n![x]({})\n", saved.path),
    )
    .unwrap();
    image_index::register(
      &root,
      "a/note.md",
      &saved.workspace_path,
      &saved.filename,
      &saved.id,
      &saved.path,
    )
    .unwrap();

    let root_text = root.to_string_lossy().to_string();
    let moved = move_entry(root_text.clone(), "a/note.md".into(), "b/c".into()).unwrap();
    assert_eq!(moved.entry.path, "b/c/note.md");
    assert!(!root.join("a/note.md").exists());
    assert_eq!(moved.links.len(), 1, "应返回被改写的图片链接");
    assert_eq!(moved.links[0].new, "../../.img/2026/20261129101421.png");
    assert_eq!(moved.links[0].workspace, ".img/2026/20261129101421.png");
    let content = fs::read_to_string(root.join("b/c/note.md")).unwrap();
    assert!(content.contains("../../.img/2026/20261129101421.png"));

    let index = image_index::load(&root).unwrap();
    let reference = &index.images[0].references[0];
    assert_eq!(reference.note, "b/c/note.md");
    assert_eq!(reference.link, "../../.img/2026/20261129101421.png");

    fs::create_dir_all(root.join("d")).unwrap();
    fs::write(root.join("d/note.md"), "other").unwrap();
    assert!(
      move_entry(root_text.clone(), "b/c/note.md".into(), "d".into()).is_err(),
      "目标目录同名文件应拒绝移动"
    );

    assert!(
      move_entry(root_text.clone(), "b".into(), "d".into()).is_err(),
      "只能移动笔记文件"
    );

    let same = move_entry(root_text, "b/c/note.md".into(), "b/c".into()).unwrap();
    assert!(same.links.is_empty(), "移动到原目录应是 no-op");
    assert_eq!(same.entry.path, "b/c/note.md");

    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn moves_note_at_same_depth_and_only_updates_index_path() {
    let root = temp_dir();
    fs::create_dir_all(root.join("a")).unwrap();
    fs::create_dir_all(root.join("b")).unwrap();
    let saved = save_image_bytes(&root, "a/note.md", "20261129101421", "png", b"x").unwrap();
    fs::write(
      root.join("a/note.md"),
      format!("# 同层移动\n\n![x]({})\n", saved.path),
    )
    .unwrap();
    image_index::register(
      &root,
      "a/note.md",
      &saved.workspace_path,
      &saved.filename,
      &saved.id,
      &saved.path,
    )
    .unwrap();

    let root_text = root.to_string_lossy().to_string();
    let moved = move_entry(root_text, "a/note.md".into(), "b".into()).unwrap();
    assert_eq!(moved.entry.path, "b/note.md");
    assert_eq!(moved.links.len(), 1);
    assert_eq!(
      moved.links[0].old, moved.links[0].new,
      "同层移动时链接不变，但仍要返回索引映射"
    );
    let content = fs::read_to_string(root.join("b/note.md")).unwrap();
    assert!(content.contains(&saved.path));

    let index = image_index::load(&root).unwrap();
    assert_eq!(index.images[0].references[0].note, "b/note.md");
    assert_eq!(index.images[0].references[0].link, saved.path);

    fs::remove_dir_all(root).unwrap();
  }
}
