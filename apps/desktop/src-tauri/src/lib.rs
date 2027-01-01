use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
  fs,
  path::{Component, Path, PathBuf},
  time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
#[cfg(not(any(target_os = "windows", target_os = "android")))]
use tauri::Emitter;
use tauri_plugin_clipboard_manager::ClipboardExt;

mod image_index;

#[cfg(any(target_os = "windows", target_os = "linux"))]
mod sync_conflict;

#[cfg(target_os = "windows")]
mod file_watch;
#[cfg(target_os = "windows")]
mod desktop_windows;

#[cfg(target_os = "windows")]
fn suppress_file_watch() {
  file_watch::suppress_for(std::time::Duration::from_millis(2500));
}

#[cfg(not(target_os = "windows"))]
fn suppress_file_watch() {}


/// Android 存储适配层。
///
/// 桌面端笔记区是一个绝对路径，Android 上没有这个概念：用户通过 SAF 选择一个目录，
/// 拿到的是 content:// URI，只能经 ContentResolver 访问。这里把「一个 URI」当作笔记区根，
/// 内部再用相对路径递归展开，使前端的 root + 相对路径模型保持不变。
#[cfg(target_os = "android")]
mod android {
  use super::*;
  use std::io::Read;
  use tauri_plugin_android_fs::{AndroidFsExt, Entry, FsUri};

  /// 前端存的是 FsUri 的 JSON（含 document_top_tree_uri），只有这样才能在
  /// App 重启后仍然对整棵树保有权限；纯 URI 字符串会丢掉这层信息。
  pub fn root(value: &str) -> FsUri {
    FsUri::from_json_str(value).unwrap_or_else(|_| FsUri::from_uri(value.to_string()))
  }

  pub fn encode(uri: &FsUri) -> String {
    uri.to_json_string()
      .unwrap_or_else(|_| uri.uri.clone())
  }

  /// 弹系统目录选择器，并把授权持久化（重启后仍可读写）。
  pub fn pick_dir(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    let api = app.android_fs_async();
    let picked = tauri::async_runtime::block_on(async {
      let picked = api
        .picker()
        .pick_dir(None, false)
        .await
        .map_err(|error| format!("打开目录选择器失败：{error}"))?;
      if let Some(uri) = &picked {
        api
          .picker()
          .persist_uri_permission(uri)
          .await
          .map_err(|error| format!("保存目录授权失败：{error}"))?;
      }
      Ok::<_, String>(picked)
    })?;
    Ok(picked.as_ref().map(encode))
  }

  fn join(prefix: &str, name: &str) -> String {
    if prefix.is_empty() {
      name.to_string()
    } else {
      format!("{prefix}/{name}")
    }
  }

  fn is_note_name(name: &str) -> bool {
    match name.rsplit_once('.') {
      Some((_, ext)) => matches!(
        ext.to_ascii_lowercase().as_str(),
        "md" | "markdown" | "txt"
      ),
      None => false,
    }
  }

  fn is_markdown_name(name: &str) -> bool {
    match name.rsplit_once('.') {
      Some((_, ext)) => matches!(ext.to_ascii_lowercase().as_str(), "md" | "markdown"),
      None => false,
    }
  }

  /// 只读文件开头，足够解析 frontmatter；整篇读进来在 SAF 上太贵。
  fn read_head(app: &tauri::AppHandle, uri: &FsUri, limit: usize) -> Option<String> {
    let api = app.android_fs_async();
    let mut file = tauri::async_runtime::block_on(api.open_file_readable(uri)).ok()?;
    let mut buffer = vec![0u8; limit];
    let read = file.read(&mut buffer).ok()?;
    buffer.truncate(read);
    Some(String::from_utf8_lossy(&buffer).into_owned())
  }

  /// 文件夹的稳定 id：桌面端写在 `.mdynote-id` 文件里，安卓也要读，
  /// 否则外部改名/移动时算不出「旧路径→新路径」，图片索引对不上。
  fn read_folder_id(app: &tauri::AppHandle, dir: &FsUri) -> Option<String> {
    let api = app.android_fs_async();
    let file = tauri::async_runtime::block_on(api.resolve_file_uri(dir, ".mdynote-id")).ok()?;
    let bytes = tauri::async_runtime::block_on(api.read(&file)).ok()?;
    let text = String::from_utf8_lossy(&bytes).trim().to_string();
    if text.is_empty() {
      None
    } else {
      Some(text)
    }
  }

  fn frontmatter_field(text: &str, key: &str) -> Option<String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text.strip_prefix("---")?;
    let end = rest.find("\n---")?;
    for line in rest[..end].lines() {
      if let Some(value) = line.strip_prefix(key) {
        let value = value.trim().trim_matches('"').trim_matches('\'').trim();
        if !value.is_empty() {
          return Some(value.to_string());
        }
      }
    }
    None
  }

  fn walk(
    app: &tauri::AppHandle,
    dir: &FsUri,
    prefix: &str,
    entries: &mut Vec<NotebookEntry>,
  ) -> Result<(), String> {
    let api = app.android_fs_async();
    let children = tauri::async_runtime::block_on(api.read_dir(dir))
      .map_err(|error| format!("读取目录失败：{error}"))?;

    for child in children {
      match child {
        Entry::Dir { uri, name, .. } => {
          // 与桌面端 walk 保持一致的过滤规则
          if name.starts_with('.') || name == "node_modules" || name == "target" {
            continue;
          }
          let path = join(prefix, &name);
          entries.push(NotebookEntry {
            path: path.clone(),
            name: name.clone(),
            title: name,
            kind: "folder".into(),
            id: read_folder_id(app, &uri),
            header_modified: None,
            created: 0,
            modified: 0,
          });
          walk(app, &uri, &path, entries)?;
        }
        Entry::File { uri, name, .. } => {
          if name.starts_with('.') {
            continue;
          }
          let is_note = is_note_name(&name);
          // frontmatter 只读一次：原先 title 和 id 各读一次头部，
          // 每个 .md 就多一次 SAF 打开——304 篇时这是实打实的两倍耗时。
          // 8KB 也降到 1KB，frontmatter 通常在头 300 字节内。
          let head = if is_note && is_markdown_name(&name) {
            read_head(app, &uri, 1024)
          } else {
            None
          };
          let header_modified = if is_note && is_markdown_name(&name) {
            head.as_deref().and_then(|text| frontmatter_field(text, "modified:"))
          } else {
            None
          };
          let title = if is_note && is_markdown_name(&name) {
            head.clone()
              .and_then(|text| frontmatter_field(&text, "title:"))
              .unwrap_or_else(|| {
                name.rsplit_once('.').map(|(stem, _)| stem.to_string()).unwrap_or_else(|| name.clone())
              })
          } else {
            name.clone()
          };
          let id = if is_note && is_markdown_name(&name) {
            head.and_then(|text| frontmatter_field(&text, "id:"))
          } else {
            None
          };
          entries.push(NotebookEntry {
            path: join(prefix, &name),
            name,
            title,
            kind: if is_note { "note".into() } else { "file".into() },
            id,
            header_modified,
            created: 0,
            modified: 0,
          });
        }
      }
    }
    Ok(())
  }


  // ---- 单个文件读写 ----

  pub fn resolve(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<FsUri, String> {
    if rel.contains("..") {
      return Err("路径不能包含 ..".into());
    }
    let dir = root(root_value);
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.resolve_file_uri(&dir, rel))
      .map_err(|error| format!("路径无效：{error}"))
  }

  /// 解析目录。注意 `resolve_file_uri` 只接受文件路径，传目录会报 "not a file"。
  pub fn resolve_dir(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
  ) -> Result<FsUri, String> {
    if rel.contains("..") {
      return Err("路径不能包含 ..".into());
    }
    let dir = root(root_value);
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.resolve_dir_uri(&dir, rel))
      .map_err(|error| format!("目录无效：{error}"))
  }

  pub fn read_text(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<String, String> {
    let uri = resolve(app, root_value, rel)?;
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.read_to_string(&uri))
      .map_err(|error| format!("读取失败：{error}"))
  }

  pub fn read_bytes(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<Vec<u8>, String> {
    let uri = resolve(app, root_value, rel)?;
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.read(&uri)).map_err(|error| format!("读取失败：{error}"))
  }

  pub fn write_text(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    content: &str,
  ) -> Result<(), String> {
    if rel.contains("..") {
      return Err("路径不能包含 ..".into());
    }
    let dir = root(root_value);
    let api = app.android_fs_async();

    // 先按相对路径解析；解析不到说明文件还不存在，走新建分支。
    let target = tauri::async_runtime::block_on(api.resolve_file_uri(&dir, rel));
    let uri = match target {
      Ok(uri) => uri,
      Err(_) => tauri::async_runtime::block_on(api.create_new_file(&dir, rel, None))
        .map_err(|error| format!("新建文件失败：{error}"))?,
    };
    tauri::async_runtime::block_on(api.write(&uri, content.as_bytes()))
      .map_err(|error| format!("保存失败：{error}"))
  }

  /// 写二进制内容（图片）。write_text 只能写字符串，图片要走这条。
  pub fn write_bytes(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    bytes: &[u8],
    mime: &str,
  ) -> Result<(), String> {
    if rel.contains("..") {
      return Err("路径不能包含 ..".into());
    }
    let dir = root(root_value);
    let api = app.android_fs_async();
    let target = tauri::async_runtime::block_on(api.resolve_file_uri(&dir, rel));
    let uri = match target {
      Ok(uri) => uri,
      Err(_) => tauri::async_runtime::block_on(api.create_new_file(&dir, rel, Some(mime)))
        .map_err(|error| format!("新建图片文件失败：{error}"))?,
    };
    tauri::async_runtime::block_on(api.write(&uri, bytes))
      .map_err(|error| format!("写入图片失败：{error}"))
  }

  /// 弹系统图片选择器，返回选中的 content:// URI（取消返回 None）。
  pub fn pick_image(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    let api = app.android_fs_async();
    let picked = tauri::async_runtime::block_on(api.picker().pick_file(None, &["image/*"], false))
      .map_err(|error| format!("打开图片选择器失败：{error}"))?;
    Ok(picked.map(|uri| uri.uri))
  }

  /// 读取任意 content:// URI 的字节和显示名。
  pub fn read_uri(app: &tauri::AppHandle, uri_value: &str) -> Result<(Vec<u8>, String), String> {
    let api = app.android_fs_async();
    let uri = FsUri::from_uri(uri_value.to_string());
    let bytes = tauri::async_runtime::block_on(api.read(&uri))
      .map_err(|error| format!("读取图片失败：{error}"))?;
    let name = tauri::async_runtime::block_on(api.get_name(&uri)).unwrap_or_default();
    Ok((bytes, name))
  }

  /// 修改时间。用 open_file_readable 拿到的 std::fs::File 上取 metadata，
  /// 比解析 Entry 更省事，也不受 file provider 元数据能力差异影响。
  pub fn modified(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<u64, String> {
    let uri = resolve(app, root_value, rel)?;
    let api = app.android_fs_async();
    let file = tauri::async_runtime::block_on(api.open_file_readable(&uri))
      .map_err(|error| format!("读取文件信息失败：{error}"))?;
    let metadata = file
      .metadata()
      .map_err(|error| format!("读取文件信息失败：{error}"))?;
    Ok(millis(metadata.modified()))
  }

  pub fn hash(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<String, String> {
    let bytes = read_bytes(app, root_value, rel)?;
    // 与桌面端一致：统一行尾，且忽略 frontmatter 里的 modified 时间戳
    Ok(super::normalized_note_hash(&bytes))
  }

  pub fn list_workspace_files(
    app: &tauri::AppHandle,
    root_value: &str,
    dir: &str,
  ) -> Result<Vec<String>, String> {
    let dir_uri = if dir.is_empty() {
      root(root_value)
    } else {
      resolve_dir(app, root_value, dir)?
    };
    let api = app.android_fs_async();
    let children = match tauri::async_runtime::block_on(api.read_dir(&dir_uri)) {
      Ok(children) => children,
      // 目录不存在时与桌面端一致：返回空列表而不是报错
      Err(_) => return Ok(Vec::new()),
    };
    let mut names: Vec<String> = children
      .into_iter()
      .filter_map(|child| match child {
        Entry::File { name, .. } => {
          if name.to_lowercase().ends_with(".md") {
            Some(name)
          } else {
            None
          }
        }
        Entry::Dir { .. } => None,
      })
      .collect();
    names.sort_by(|left, right| left.to_lowercase().cmp(&right.to_lowercase()));
    Ok(names)
  }

  fn entry_of(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    kind: &str,
  ) -> NotebookEntry {
    let name = rel.rsplit('/').next().unwrap_or(rel).to_string();
    let is_note = kind == "note";
    let head = if is_note {
      read_note_head(app, root_value, rel)
    } else {
      None
    };
    let title = if is_note {
      head.as_deref()
        .and_then(|text| frontmatter_field(text, "title:"))
        .unwrap_or_else(|| {
          name
            .rsplit_once('.')
            .map(|(stem, _)| stem.to_string())
            .unwrap_or_else(|| name.clone())
        })
    } else {
      name.clone()
    };
    let id = if is_note {
      head.as_deref().and_then(|text| frontmatter_field(text, "id:"))
    } else {
      None
    };
    let header_modified = if is_note {
      head.as_deref()
        .and_then(|text| frontmatter_field(text, "modified:"))
    } else {
      None
    };
    NotebookEntry {
      path: rel.to_string(),
      name,
      title,
      kind: kind.to_string(),
      id,
      header_modified,
      created: 0,
      modified: 0,
    }
  }

  fn read_note_head(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Option<String> {
    let uri = resolve(app, root_value, rel).ok()?;
    read_head(app, &uri, 8192)
  }

  pub fn create_note(
    app: &tauri::AppHandle,
    root_value: &str,
    parent: &str,
    name: &str,
  ) -> Result<NotebookEntry, String> {
    let mut filename = name.trim().to_string();
    if !is_note_name(&filename) {
      filename.push_str(".md");
    }
    let rel = join(parent, &filename);
    let dir = root(root_value);
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.create_new_file(&dir, &rel, Some("text/markdown")))
      .map_err(|error| format!("新建笔记失败：{error}"))?;
    Ok(entry_of(app, root_value, &rel, "note"))
  }

  pub fn create_folder(
    app: &tauri::AppHandle,
    root_value: &str,
    parent: &str,
    name: &str,
  ) -> Result<NotebookEntry, String> {
    let rel = join(parent, name.trim());
    let dir = root(root_value);
    let api = app.android_fs_async();
    tauri::async_runtime::block_on(api.create_dir_all(&dir, &rel))
      .map_err(|error| format!("新建文件夹失败：{error}"))?;
    Ok(entry_of(app, root_value, &rel, "folder"))
  }


  pub fn rename(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    name: &str,
  ) -> Result<NotebookEntry, String> {
    let uri = resolve(app, root_value, rel)?;
    let api = app.android_fs_async();
    let is_dir = matches!(
      tauri::async_runtime::block_on(api.get_type(&uri)),
      Ok(tauri_plugin_android_fs::EntryType::Dir)
    );

    let mut target = name.trim().to_string();
    // 与桌面端一致：没写扩展名时沿用原扩展名
    if !is_dir && !target.contains('.') {
      if let Some((_, extension)) = rel.rsplit_once('.') {
        target.push('.');
        target.push_str(extension);
      }
    }

    tauri::async_runtime::block_on(api.rename(&uri, &target))
      .map_err(|error| format!("重命名失败：{error}"))?;

    let parent = rel.rsplit_once('/').map(|(head, _)| head).unwrap_or("");
    let new_rel = join(parent, &target);
    let kind = if is_dir {
      "folder"
    } else if is_note_name(&target) {
      "note"
    } else {
      "file"
    };
    Ok(entry_of(app, root_value, &new_rel, kind))
  }


  /// 把笔记移动到另一个文件夹。
  ///
  /// SAF 的 rename 只能在同一父目录内改名，跨目录没有对应的原子操作，
  /// 所以这里是「读 → 在目标目录新建并写 → 删源」。顺序保证任何一步失败都不会丢内容：
  /// 先读出字节，写成功之后才删源文件。
  pub fn move_note(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    target_folder: &str,
  ) -> Result<MovedNote, String> {
    let name = rel.rsplit('/').next().ok_or("路径没有文件名")?.to_string();
    let new_rel = join(target_folder, &name);
    if new_rel == rel {
      return Ok(MovedNote {
        entry: entry_of(app, root_value, rel, "note"),
        links: Vec::new(),
      });
    }

    let bytes = read_bytes(app, root_value, rel)?;
    let target_dir = if target_folder.is_empty() {
      root(root_value)
    } else {
      resolve_dir(app, root_value, target_folder)?
    };

    let api = app.android_fs_async();
    let created = tauri::async_runtime::block_on(api.create_new_file(&target_dir, &name, None))
      .map_err(|error| format!("移动失败：{error}"))?;
    if let Err(error) = tauri::async_runtime::block_on(api.write(&created, &bytes)) {
      // 写失败就把刚建的空文件删掉，避免留下半个文件
      let _ = tauri::async_runtime::block_on(api.remove_file(&created));
      return Err(format!("移动失败：{error}"));
    }

    // 换了目录，笔记里的图片相对链接要跟着改
    let mut links: Vec<MovedNoteLink> = Vec::new();
    if is_markdown_name(&name) {
      let mut text = String::from_utf8_lossy(&bytes).into_owned();
      for src in markdown_image_sources(&text) {
        if links.iter().any(|link| link.old == src) {
          continue;
        }
        let Ok(workspace) = workspace_image_path(rel, &src) else {
          continue;
        };
        let Ok(new_link) = image_relative_path(&new_rel, &workspace) else {
          continue;
        };
        links.push(MovedNoteLink {
          old: src,
          new: new_link,
          workspace,
        });
      }

      // 长链接先替换，避免 `a.png` 把 `a.png2` 这类前缀改坏
      let mut ordered: Vec<&MovedNoteLink> =
        links.iter().filter(|link| link.old != link.new).collect();
      ordered.sort_by(|left, right| right.old.len().cmp(&left.old.len()));
      let mut replaced = false;
      for link in ordered {
        if text.contains(&link.old) {
          text = text.replace(&link.old, &link.new);
          replaced = true;
        }
      }
      if replaced {
        if let Err(error) = write_text(app, root_value, &new_rel, &text) {
          let _ = tauri::async_runtime::block_on(api.remove_file(&created));
          return Err(format!("移动后更新图片链接失败：{error}"));
        }
      }
    }

    let source = resolve(app, root_value, rel)?;
    tauri::async_runtime::block_on(api.remove_file(&source))
      .map_err(|error| format!("移动后删除原文件失败：{error}"))?;

    Ok(MovedNote {
      entry: entry_of(app, root_value, &new_rel, "note"),
      links,
    })
  }

  /// 递归收集目录下的所有文件（相对 source 的路径, 字节）。
  fn collect_files(
    app: &tauri::AppHandle,
    dir: &FsUri,
    prefix: &str,
    files: &mut Vec<(String, Vec<u8>)>,
  ) -> Result<(), String> {
    let api = app.android_fs_async();
    let children = tauri::async_runtime::block_on(api.read_dir(dir))
      .map_err(|error| format!("读取目录失败：{error}"))?;
    for child in children {
      match child {
        Entry::Dir { uri, name, .. } => {
          collect_files(app, &uri, &join(prefix, &name), files)?;
        }
        Entry::File { uri, name, .. } => {
          let bytes = tauri::async_runtime::block_on(api.read(&uri))
            .map_err(|error| format!("读取文件失败：{error}"))?;
          files.push((join(prefix, &name), bytes));
        }
      }
    }
    Ok(())
  }

  /// 写字节到相对路径（文件不存在就新建）。mime 传 None：插件按文件名推断，
  /// 避免 `application/octet-stream` 之类把扩展名改掉。
  fn write_bytes_auto(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    bytes: &[u8],
  ) -> Result<(), String> {
    if rel.contains("..") {
      return Err("路径不能包含 ..".into());
    }
    let dir = root(root_value);
    let api = app.android_fs_async();
    let target = tauri::async_runtime::block_on(api.resolve_file_uri(&dir, rel));
    let uri = match target {
      Ok(uri) => uri,
      Err(_) => tauri::async_runtime::block_on(api.create_new_file(&dir, rel, None))
        .map_err(|error| format!("新建文件失败：{error}"))?,
    };
    tauri::async_runtime::block_on(api.write(&uri, bytes))
      .map_err(|error| format!("写入文件失败：{error}"))
  }

  /// 把文件夹移动到另一个文件夹：SAF 没有跨目录 rename，递归读 → 写 → 删源。
  /// 移动后按新目录重写里面 Markdown 笔记的图片链接（和桌面端 move_folder 同一套语义）。
  pub fn move_folder(
    app: &tauri::AppHandle,
    root_value: &str,
    rel: &str,
    target_folder: &str,
  ) -> Result<MovedFolder, String> {
    let name = rel.rsplit('/').next().ok_or("文件夹没有名称")?.to_string();
    let new_rel = join(target_folder, &name);
    if new_rel == rel {
      return Ok(MovedFolder {
        entry: entry_of(app, root_value, rel, "folder"),
        notes: Vec::new(),
      });
    }
    if target_folder == rel || target_folder.starts_with(&format!("{rel}/")) {
      return Err("不能把文件夹移动到它自己或子文件夹里".into());
    }
    let target_parent = if target_folder.is_empty() {
      root(root_value)
    } else {
      resolve_dir(app, root_value, target_folder)?
    };
    let api = app.android_fs_async();
    if tauri::async_runtime::block_on(api.resolve_dir_uri(&target_parent, &name)).is_ok() {
      return Err("目标文件夹已有同名文件夹".into());
    }
    let source_uri = resolve_dir(app, root_value, rel)?;
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    collect_files(app, &source_uri, "", &mut files)?;

    let mut notes: Vec<MovedFolderNote> = Vec::new();
    for (inner, bytes) in &files {
      let old_note = join(rel, inner);
      let new_note = join(&new_rel, inner);
      let mut data = bytes.clone();
      let mut links: Vec<MovedNoteLink> = Vec::new();
      if is_markdown_name(inner.rsplit('/').next().unwrap_or(inner)) {
        let mut text = String::from_utf8_lossy(bytes).into_owned();
        for src in markdown_image_sources(&text) {
          if links.iter().any(|link| link.old == src) {
            continue;
          }
          let Ok(workspace) = workspace_image_path(&old_note, &src) else {
            continue;
          };
          let Ok(new_link) = image_relative_path(&new_note, &workspace) else {
            continue;
          };
          links.push(MovedNoteLink {
            old: src,
            new: new_link,
            workspace,
          });
        }
        let mut ordered: Vec<&MovedNoteLink> =
          links.iter().filter(|link| link.old != link.new).collect();
        ordered.sort_by(|left, right| right.old.len().cmp(&left.old.len()));
        let mut replaced = false;
        for link in ordered {
          if text.contains(&link.old) {
            text = text.replace(&link.old, &link.new);
            replaced = true;
          }
        }
        if replaced {
          data = text.into_bytes();
        }
        if let Err(error) = write_bytes_auto(app, root_value, &new_note, &data) {
          return Err(format!("移动文件夹失败：{error}"));
        }
        notes.push(MovedFolderNote {
          old_path: old_note,
          new_path: new_note,
          links,
        });
      } else if let Err(error) = write_bytes_auto(app, root_value, &new_note, &data) {
        return Err(format!("移动文件夹失败：{error}"));
      }
    }

    tauri::async_runtime::block_on(api.remove_dir_all(&source_uri))
      .map_err(|error| format!("移动后删除原文件夹失败：{error}"))?;

    Ok(MovedFolder {
      entry: entry_of(app, root_value, &new_rel, "folder"),
      notes,
    })
  }

  pub fn remove(app: &tauri::AppHandle, root_value: &str, rel: &str) -> Result<(), String> {
    let api = app.android_fs_async();
    // 目录要用 resolve_dir 解析：resolve（resolve_file_uri）只认文件，传目录会报 not a file。
    if let Ok(dir) = resolve_dir(app, root_value, rel) {
      return tauri::async_runtime::block_on(api.remove_dir_all(&dir))
        .map_err(|error| format!("删除失败：{error}"));
    }
    let uri = resolve(app, root_value, rel)?;
    tauri::async_runtime::block_on(api.remove_file(&uri))
      .map_err(|error| format!("删除失败：{error}"))
  }


  pub fn notebook(app: &tauri::AppHandle, root_value: &str) -> Result<NotebookData, String> {
    let dir = root(root_value);
    let api = app.android_fs_async();
    let name = tauri::async_runtime::block_on(api.get_name(&dir)).unwrap_or_else(|_| "笔记区".into());
    let mut entries = Vec::new();
    walk(app, &dir, "", &mut entries)?;
    Ok(NotebookData {
      root: encode(&dir),
      name,
      entries,
    })
  }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct NotebookEntry {
  path: String,
  name: String,
  title: String,
  kind: String,
  /// 稳定 ID：Markdown 来自 frontmatter，文件夹来自 .mdynote-id，其他文件为空。
  id: Option<String>,
  /// Markdown frontmatter 里的 modified（原始字符串）；旧笔记可能没有。
  header_modified: Option<String>,
  created: u64,
  modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NotebookData {
  root: String,
  name: String,
  entries: Vec<NotebookEntry>,
  #[cfg(any(target_os = "windows", target_os = "linux"))]
  sync_conflicts: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedTextFile {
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

/// 常见纯文本扩展名：客户端按纯文本打开，不当作 Markdown 解析。
const PLAIN_TEXT_EXTENSIONS: &[&str] = &[
  "txt", "text", "log", "json", "jsonc", "json5", "xml", "xsd", "xsl", "svg", "yaml", "yml",
  "toml", "ini", "cfg", "conf", "properties", "env", "csv", "tsv", "html", "htm", "xhtml",
  "css", "scss", "less", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "java", "kt", "c",
  "h", "cc", "cpp", "cxx", "hpp", "cs", "go", "rs", "rb", "php", "pl", "lua", "r", "sql",
  "sh", "bash", "zsh", "fish", "bat", "cmd", "ps1", "tex", "sty", "cls", "bib", "rst", "adoc",
  "org", "diff", "patch", "srt", "vtt", "ics", "proto", "graphql", "gql", "vue", "svelte",
  "astro", "swift", "dart", "scala", "groovy", "gradle", "mk", "cmake", "m", "mm",
];

fn is_plain_text_file(path: &Path) -> bool {
  path
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| {
      PLAIN_TEXT_EXTENSIONS
        .iter()
        .any(|extension| value.eq_ignore_ascii_case(extension))
    })
    .unwrap_or(false)
}

/// Markdown 或受支持的纯文本文件。
fn is_text_file(path: &Path) -> bool {
  is_markdown_file(path) || is_plain_text_file(path)
}

fn frontmatter_value(value: &str) -> Option<String> {
  let value = value.trim().trim_matches('"').trim_matches('\'').trim();
  if value.is_empty() { None } else { Some(value.to_string()) }
}

/// 一次读出头部的 title / id / modified；.txt 等没有 YAML 头的笔记返回空。
fn frontmatter_fields(path: &Path) -> (Option<String>, Option<String>, Option<String>) {
  if !is_markdown_file(path) {
    return (None, None, None);
  }
  let Ok(text) = fs::read_to_string(path) else {
    return (None, None, None);
  };
  let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
  let Some(rest) = text.strip_prefix("---") else {
    return (None, None, None);
  };
  let Some(end) = rest.find("\n---") else {
    return (None, None, None);
  };
  let mut title = None;
  let mut id = None;
  let mut modified = None;
  for line in rest[..end].lines() {
    let line = line.trim_end_matches('\r');
    if title.is_none() {
      if let Some(value) = line.strip_prefix("title:") {
        title = frontmatter_value(value);
      }
    }
    if id.is_none() {
      if let Some(value) = line.strip_prefix("id:") {
        id = frontmatter_value(value);
      }
    }
    if modified.is_none() {
      if let Some(value) = line.strip_prefix("modified:") {
        modified = frontmatter_value(value);
      }
    }
  }
  (title, id, modified)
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
  let (frontmatter_title, frontmatter_id, header_modified) = if kind == "note" {
    frontmatter_fields(path)
  } else {
    (None, None, None)
  };
  let title = if kind == "note" {
    if extension == "md" || extension == "markdown" {
      frontmatter_title.unwrap_or_else(|| {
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
    frontmatter_id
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
    header_modified: if kind == "note" { header_modified } else { None },
    created,
    modified,
  }
}

fn walk(
  root: &Path,
  current: &Path,
  entries: &mut Vec<NotebookEntry>,
  conflicts: &mut Vec<String>,
) -> Result<(), String> {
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
      walk(root, &path, entries, conflicts)?;
    } else if path.is_file() {
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      if sync_conflict::collect(root, &path, conflicts) {
        continue;
      }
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
  let mut sync_conflicts = Vec::new();
  walk(&root, &root, &mut entries, &mut sync_conflicts)?;
  #[cfg(any(target_os = "windows", target_os = "linux"))]
  {
    sync_conflict::collect_metadata(&root, &mut sync_conflicts)?;
    sync_conflicts.sort_unstable();
  }
  let name = root
    .file_name()
    .and_then(|value| value.to_str())
    .unwrap_or("笔记区")
    .to_string();
  Ok(NotebookData {
    root: root.to_string_lossy().to_string(),
    name,
    entries,
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    sync_conflicts,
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

/// 文件/目录选择器。
///
/// 桌面端用 rfd 的原生对话框；Android 没有这套 API，走的是 SAF 目录授权
/// （后续用 tauri-plugin-android-fs 接），这里先返回 None，
/// 保证编辑器部分能先跑起来。
mod dialog {
  use std::path::PathBuf;

  #[cfg(not(target_os = "android"))]
  pub fn folder(title: &str) -> Option<PathBuf> {
    rfd::FileDialog::new().set_title(title).pick_folder()
  }

  #[cfg(target_os = "android")]
  #[allow(dead_code)]
  pub fn folder(_title: &str) -> Option<PathBuf> {
    None
  }

  #[cfg(not(target_os = "android"))]
  pub fn file(title: &str, filter_name: &str, extensions: &[&str]) -> Option<PathBuf> {
    rfd::FileDialog::new()
      .set_title(title)
      .add_filter(filter_name, extensions)
      .pick_file()
  }

  /// 多个过滤器的打开对话框；第一个过滤器是默认选中的。
  #[cfg(not(target_os = "android"))]
  pub fn file_with_filters(title: &str, filters: &[(&str, &[&str])]) -> Option<PathBuf> {
    let mut dialog = rfd::FileDialog::new().set_title(title);
    for (name, extensions) in filters {
      dialog = dialog.add_filter(*name, *extensions);
    }
    dialog.pick_file()
  }

  #[cfg(target_os = "android")]
  pub fn file(_title: &str, _filter_name: &str, _extensions: &[&str]) -> Option<PathBuf> {
    None
  }

  /// 安卓没有「独立文件模式」的对话框；桌面的 open_text_file 会调用它，
  /// 这里给个空垫片让两个平台都能编译。
  #[cfg(target_os = "android")]
  #[allow(dead_code)]
  pub fn file_with_filters(_title: &str, _filters: &[(&str, &[&str])]) -> Option<PathBuf> {
    None
  }
}

#[tauri::command]
fn pick_folder(app: tauri::AppHandle) -> Option<String> {
  #[cfg(target_os = "android")]
  {
    // SAF 目录选择器；用户取消或失败都返回 None
    return android::pick_dir(&app).ok().flatten();
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    dialog::folder("选择笔记区").map(|path| path.to_string_lossy().to_string())
  }
}

#[tauri::command]
fn open_notebook(app: tauri::AppHandle) -> Result<Option<NotebookData>, String> {
  #[cfg(target_os = "android")]
  {
    let Some(picked) = android::pick_dir(&app)? else {
      return Ok(None);
    };
    // Android 走 SAF，没有 asset 协议的路径 scope 可加
    return android::notebook(&app, &picked).map(Some);
  }
  #[cfg(not(target_os = "android"))]
  {
    let Some(folder) = dialog::folder("打开笔记区")
    else {
      return Ok(None);
    };
    let data = notebook_data(&folder)?;
    allow_notebook_assets(&app, Path::new(&data.root));
    Ok(Some(data))
  }
}

/// 打开单个 Markdown 文件（独立文件模式）。
/// 不扫描目录、不写 meta/image 索引，点取消返回 None。
#[tauri::command]
fn open_text_file(app: tauri::AppHandle) -> Result<Option<OpenedTextFile>, String> {
  // 默认过滤器只列 Markdown 和 txt；其他纯文本（json/xml/yaml…）通过「所有文件」
  // 选中，或直接拖进窗口。Windows 对话框会固定显示「名字 (扩展名列表)」，
  // 所以不再单列「常见纯文本」那一项，避免下拉框里出现一长串扩展名。
  let filters: Vec<(&str, &[&str])> = vec![
    ("Markdown 与文本", &["md", "markdown", "txt"]),
    ("所有文件", &["*"]),
  ];
  let Some(file) = dialog::file_with_filters("打开文件", &filters) else {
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
  Ok(Some(OpenedTextFile {
    path: file.to_string_lossy().to_string(),
    name,
    content,
  }))
}

fn read_markdown_file_at(path: &Path) -> Result<String, String> {
  if !is_text_file(path) {
    return Err("不支持此格式：只能打开 Markdown 或纯文本文件".into());
  }
  fs::read_to_string(path).map_err(|error| format!("读取文件失败：{error}"))
}

#[tauri::command]
fn read_markdown_file(app: tauri::AppHandle, path: String) -> Result<String, String> {
  let file_path = Path::new(&path);
  let content = read_markdown_file_at(file_path)?;
  if let Some(parent) = file_path.parent() {
    let scope = app.asset_protocol_scope();
    if let Err(error) = scope.allow_directory(parent, true) {
      log::warn!("允许独立文件资源目录失败：{error}");
    }
  }
  Ok(content)
}

// 不用 mtime 推断内容相同。长度不同直接写，长度相同再比较，空文件不存在时仍创建。
fn write_if_changed(path: &Path, content: &str, json: bool) -> std::io::Result<bool> {
  #[cfg(target_os = "windows")]
  if json || fs::metadata(path).is_ok_and(|m| m.len() == content.len() as u64) {
    if let Ok(bytes) = fs::read(path) {
      if bytes == content.as_bytes() {
        return Ok(false);
      }
      if json {
        if let (Ok(previous), Ok(next)) = (
          serde_json::from_slice::<serde_json::Value>(&bytes),
          serde_json::from_str::<serde_json::Value>(content),
        ) {
          if previous == next { return Ok(false); }
        }
      }
    }
  }
  #[cfg(not(target_os = "windows"))]
  let _ = json;
  fs::write(path, content)?;
  Ok(true)
}

#[tauri::command]
fn write_markdown_file(path: String, content: String) -> Result<(), String> {
  let target = PathBuf::from(&path);
  if !is_text_file(&target) {
    return Err("不支持此格式：只能保存 Markdown 或纯文本文件".into());
  }
  // 文件被外部删除后，手动保存允许在原路径重建（自动保存由前端拦截，不会走到这里）。
  // 外部文件可能被另一窗口同时打开，不能全局抑制笔记区或另一窗口的通知。
  write_if_changed(&target, &content, false).map(|_| ()).map_err(|error| format!("保存文件失败：{error}"))
}


static PENDING_OPEN_FILES: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

fn markdown_paths_from_args(args: &[String], cwd: Option<&Path>) -> Vec<String> {
  let mut paths: Vec<String> = Vec::new();
  for arg in args {
    if arg.is_empty() || arg.starts_with('-') {
      continue;
    }
    let raw = Path::new(arg);
    let resolved = if raw.is_absolute() {
      raw.to_path_buf()
    } else if let Some(cwd) = cwd {
      cwd.join(raw)
    } else {
      continue;
    };
    if !is_markdown_file(&resolved) {
      continue;
    }
    let Ok(canonical) = fs::canonicalize(&resolved) else {
      continue;
    };
    if !canonical.is_file() {
      continue;
    }
    #[cfg(target_os = "windows")]
    let canonical = explorer_path(&canonical);
    let text = canonical.to_string_lossy().to_string();
    if !paths.contains(&text) {
      paths.push(text);
    }
  }
  paths
}

fn queue_pending_open_files(paths: Vec<String>) {
  if paths.is_empty() {
    return;
  }
  if let Ok(mut pending) = PENDING_OPEN_FILES.lock() {
    for path in paths {
      if !pending.contains(&path) {
        pending.push(path);
      }
    }
  }
}

#[tauri::command]
fn take_pending_open_files(window: tauri::WebviewWindow) -> Vec<String> {
  drain_open_files(window.label())
}

fn drain_open_files(label: &str) -> Vec<String> {
  if cfg!(target_os = "windows") && label != "files" {
    return Vec::new();
  }
  PENDING_OPEN_FILES
    .lock()
    .map(|mut pending| std::mem::take(&mut *pending))
    .unwrap_or_default()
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
fn start_notebook_watch(window: tauri::WebviewWindow, root: String) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  if window.label() == desktop_windows::MAIN {
    return file_watch::start(window.app_handle().clone(), root);
  }
  let _ = (window, root);
  Ok(())
}

#[tauri::command]
fn stop_notebook_watch(window: tauri::WebviewWindow) {
  #[cfg(target_os = "windows")]
  if window.label() == desktop_windows::MAIN {
    file_watch::stop();
  }
  let _ = window;
}

/// 更新调用窗口要监听的外部文件，保留另一窗口的订阅。
#[tauri::command]
fn set_external_watch_files(window: tauri::WebviewWindow, paths: Vec<String>) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  return file_watch::set_external_files(window.app_handle(), window.label(), paths);
  #[cfg(not(target_os = "windows"))]
  {
    let _ = (window, paths);
    Ok(())
  }
}

#[tauri::command]
fn scan_notebook(app: tauri::AppHandle, root: String) -> Result<NotebookData, String> {
  #[cfg(target_os = "android")]
  {
    return android::notebook(&app, &root);
  }
  #[cfg(not(target_os = "android"))]
  {
    let data = notebook_data(Path::new(&root))?;
    allow_notebook_assets(&app, Path::new(&data.root));
    Ok(data)
  }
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
  let Some(source) = dialog::file(
    "插入图片",
    "图片",
    &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"],
  )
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

/// Android：弹系统图片选择器，把选中的图片存进 `.img/<年>/`，返回插入用的相对路径。
/// 桌面端的 pick_notebook_image 走 rfd 文件对话框，Android 上那个垫片返回 None，
/// 所以单独开一条命令走 SAF。
/// 把选中的图片（content:// URI）存进 `.img/<年>/`，返回插入用的相对路径与元数据。
/// 图库（ACTION_PICK）和 SAF（ACTION_OPEN_DOCUMENT）两条来源共用这一段。
#[tauri::command]
fn save_notebook_image_from_uri_android(
  app: tauri::AppHandle,
  root: String,
  note_path: String,
  stamp: String,
  uri: String,
) -> Result<Option<SavedImage>, String> {
  #[cfg(target_os = "android")]
  {
    return save_android_image(&app, &root, &note_path, &stamp, &uri).map(Some);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (&app, &root, &note_path, &stamp, &uri);
    Ok(None)
  }
}

#[cfg(target_os = "android")]
fn save_android_image(
  app: &tauri::AppHandle,
  root: &str,
  note_path: &str,
  stamp: &str,
  uri: &str,
) -> Result<SavedImage, String> {
  let (bytes, name) = android::read_uri(app, uri)?;
  if bytes.is_empty() {
    return Err("图片内容为空".into());
  }
  let extension = name
    .rsplit_once('.')
    .map(|(_, ext)| ext.to_string())
    .ok_or("无法识别图片格式")?;
  let extension = image_extension(&extension)?;
  let stamp = image_stamp(stamp)?;
  let year = &stamp[..4];
  let id = image_sha(&bytes);
  // 文件名带上内容哈希前 6 位，重复插入同一张图不会互相覆盖
  let filename = format!("{stamp}-{}.{}", &id[..6], extension);
  let workspace_path = format!(".img/{year}/{filename}");
  let mime = format!("image/{extension}");
  android::write_bytes(app, root, &workspace_path, &bytes, &mime)?;
  Ok(SavedImage {
    path: image_relative_path(note_path, &workspace_path)?,
    workspace_path,
    id,
    filename,
  })
}

#[tauri::command]
fn pick_notebook_image_android(
  app: tauri::AppHandle,
  root: String,
  note_path: String,
  stamp: String,
) -> Result<Option<SavedImage>, String> {
  #[cfg(target_os = "android")]
  {
    let Some(uri) = android::pick_image(&app)? else {
      return Ok(None);
    };
    return save_android_image(&app, &root, &note_path, &stamp, &uri).map(Some);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (&app, &root, &note_path, &stamp);
    Ok(None)
  }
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

/// 当前是不是调试构建。前端拿它决定要不要显示底部状态条（「已保存 / 扫描 xxx ms」
/// 这些是给开发看的），正式包里不该出现。
#[tauri::command]
fn is_debug_build() -> bool {
  cfg!(debug_assertions)
}

/// 写文本到系统剪贴板。移动端复制代码块时用：WebView 77 下
/// navigator.clipboard 不可靠，而「塞个隐藏 textarea 再 execCommand」会把
/// 输入法顶出来，所以走原生剪贴板。
#[tauri::command]
fn copy_text(app: tauri::AppHandle, text: String) -> Result<(), String> {
  app
    .clipboard()
    .write_text(text)
    .map_err(|error| format!("复制失败：{error}"))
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NotePathMove {
  old_path: String,
  new_path: String,
}

/// 监听/启动检查发现笔记路径变化后，按旧→新路径修正图片链接和索引引用。
/// 这是现有 App 内 move_note 的同一套逻辑，只是路径映射由前端按稳定 ID 算好传进来。
#[tauri::command]
fn apply_note_path_moves(root: String, moves: Vec<NotePathMove>) -> Result<(), String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let mut seen = std::collections::HashSet::new();
  for item in moves {
    if item.old_path == item.new_path
      || item.old_path.contains("..")
      || item.new_path.contains("..")
      || !seen.insert((item.old_path.clone(), item.new_path.clone()))
    {
      continue;
    }
    let links = match rewrite_note_image_links(&root_path, &item.old_path, &item.new_path) {
      Ok(links) => links,
      Err(error) => {
        log::warn!(
          "同步移动后图片链接失败（{} -> {}）：{error}",
          item.old_path,
          item.new_path
        );
        Vec::new()
      }
    };
    let pairs: Vec<(String, String)> = links
      .iter()
      .map(|link| (link.workspace.clone(), link.new.clone()))
      .collect();
    if let Err(error) = image_index::move_note_references(
      &root_path,
      &item.old_path,
      &item.new_path,
      &pairs,
    ) {
      log::warn!(
        "同步移动后图片索引失败（{} -> {}）：{error}",
        item.old_path,
        item.new_path
      );
    }
  }
  Ok(())
}

/// 直接修复当前笔记区里失效的图片相对链接，并用当前笔记内容重建索引引用。
/// 仅用于一次性修复/显式维护；不会在打开/刷新时自动调用。
#[tauri::command]
fn repair_broken_image_links(root: String) -> Result<u32, String> {
  let root_path = fs::canonicalize(&root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let mut index = image_index::load(&root_path)?;
  if index.images.is_empty() {
    return Ok(0);
  }
  let root_text = root_path.to_string_lossy().to_string();
  let mut by_filename: std::collections::HashMap<String, Vec<usize>> =
    std::collections::HashMap::new();
  for (position, record) in index.images.iter().enumerate() {
    by_filename
      .entry(record.filename.clone())
      .or_default()
      .push(position);
  }
  let data = notebook_data(&root_path)?;
  let note_entries: Vec<(String, PathBuf)> = data
    .entries
    .into_iter()
    .filter(|entry| entry.kind == "note" && is_markdown_file(Path::new(&entry.path)))
    .map(|entry| {
      let absolute = safe_join(&root_text, &entry.path);
      (entry.path, absolute.unwrap_or_default())
    })
    .filter(|(_, absolute)| absolute.is_file())
    .collect();
  let mut rewritten = 0u32;
  let mut references_by_path: std::collections::HashMap<String, Vec<image_index::ImageReference>> =
    std::collections::HashMap::new();

  for (note_path, absolute) in note_entries {
    let mut content = fs::read_to_string(&absolute)
      .map_err(|error| format!("读取笔记失败（{note_path}）：{error}"))?;
    let mut seen_sources = std::collections::HashSet::new();
    let sources = markdown_image_sources(&content);
    for src in sources {
      if !seen_sources.insert(src.clone()) {
        continue;
      }
      let Ok(workspace) = workspace_image_path(&note_path, &src) else {
        continue;
      };
      if root_path.join(&workspace).is_file() {
        continue;
      }
      let clean = src
        .split('#')
        .next()
        .unwrap_or(src.as_str())
        .split('?')
        .next()
        .unwrap_or(src.as_str());
      let decoded = decode_image_path(clean);
      let Some(name) = Path::new(&decoded).file_name().and_then(|value| value.to_str()) else {
        continue;
      };
      let Some(candidates) = by_filename.get(name) else {
        continue;
      };
      let existing: Vec<&image_index::ImageRecord> = candidates
        .iter()
        .filter_map(|position| index.images.get(*position))
        .filter(|record| root_path.join(&record.path).is_file())
        .collect();
      if existing.len() != 1 {
        continue;
      }
      let Ok(new_link) = image_relative_path(&note_path, &existing[0].path) else {
        continue;
      };
      if new_link != src && content.contains(&src) {
        content = content.replace(&src, &new_link);
        rewritten += 1;
      }
    }
    let mut per_note: Vec<(String, String)> = Vec::new();
    for src in markdown_image_sources(&content) {
      let Ok(workspace) = workspace_image_path(&note_path, &src) else {
        continue;
      };
      if !root_path.join(&workspace).is_file() {
        continue;
      }
      if let Some(existing) = per_note.iter_mut().find(|(path, _)| *path == workspace) {
        existing.1 = src;
      } else {
        per_note.push((workspace, src));
      }
    }
    for (workspace, link) in per_note {
      references_by_path
        .entry(workspace)
        .or_default()
        .push(image_index::ImageReference {
          note: note_path.clone(),
          link,
        });
    }
    if content != fs::read_to_string(&absolute).unwrap_or_default() {
      fs::write(&absolute, content).map_err(|error| format!("写回笔记失败（{note_path}）：{error}"))?;
    }
  }

  let before_images = index.images.clone();
  for record in &mut index.images {
    record.references = references_by_path.remove(&record.path).unwrap_or_default();
  }
  if index.images != before_images {
    image_index::touch_update(&mut index);
    image_index::save(&root_path, &index)?;
  }
  Ok(rewritten)
}

#[tauri::command]
fn read_workspace_file(
  app: tauri::AppHandle,
  root: String,
  path: String,
) -> Result<String, String> {
  #[cfg(target_os = "android")]
  {
    return android::read_text(&app, &root, &path);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    let absolute = safe_join(&root, &path)?;
    fs::read_to_string(absolute).map_err(|error| format!("读取失败：{error}"))
  }
}

#[tauri::command]
fn write_workspace_file(
  app: tauri::AppHandle,
  root: String,
  path: String,
  content: String,
) -> Result<(), String> {
  #[cfg(target_os = "android")]
  {
    return android::write_text(&app, &root, &path, &content);
  }
  #[cfg(not(target_os = "android"))]
  {
  let _ = &app;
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
  let json = matches!(path.as_str(), ".mdynote/local/ui-state.json" | ".mdynote/local/settings.json");
  write_if_changed(&target, &content, json).map(|_| ()).map_err(|error| format!("写入失败：{error}"))
  }
}

/// 列出笔记区里某个子目录下的文件（只返回文件名，不递归）。目录不存在时返回空列表。
fn list_workspace_files_in(root: &str, dir: &str) -> Result<Vec<String>, String> {
  let absolute = safe_join(root, dir)?;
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
fn list_workspace_files(
  app: tauri::AppHandle,
  root: String,
  dir: String,
) -> Result<Vec<String>, String> {
  #[cfg(target_os = "android")]
  {
    return android::list_workspace_files(&app, &root, &dir);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    list_workspace_files_in(&root, &dir)
  }
}

#[tauri::command]
fn read_note(app: tauri::AppHandle, root: String, path: String) -> Result<String, String> {
  #[cfg(target_os = "android")]
  {
    return android::read_text(&app, &root, &path);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    let absolute = safe_join(&root, &path)?;
    fs::read_to_string(absolute).map_err(|error| format!("读取失败：{error}"))
  }
}

fn write_note_in(root: &str, path: &str, content: &str) -> Result<bool, String> {
  let absolute = safe_join(root, path)?;
  write_if_changed(&absolute, content, false).map_err(|error| format!("保存失败：{error}"))
}

#[tauri::command]
fn write_note(
  app: tauri::AppHandle,
  root: String,
  path: String,
  content: String,
) -> Result<bool, String> {
  #[cfg(target_os = "android")]
  {
    return android::write_text(&app, &root, &path, &content).map(|_| true);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    write_note_in(&root, &path, &content)
  }
}
fn create_note_in(root: &str, parent: &str, name: &str) -> Result<NotebookEntry, String> {
  check_name(name)?;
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
fn create_note(
  app: tauri::AppHandle,
  root: String,
  parent: String,
  name: String,
) -> Result<NotebookEntry, String> {
  suppress_file_watch();
  #[cfg(target_os = "android")]
  {
    return android::create_note(&app, &root, &parent, &name);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    create_note_in(&root, &parent, &name)
  }
}
#[tauri::command]
fn create_folder(
  app: tauri::AppHandle,
  root: String,
  parent: String,
  name: String,
) -> Result<NotebookEntry, String> {
  suppress_file_watch();
  check_name(&name)?;
  #[cfg(target_os = "android")]
  {
    return android::create_folder(&app, &root, &parent, &name);
  }
  #[cfg(not(target_os = "android"))]
  {
  let _ = &app;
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
}

fn rename_entry_in(root: &str, path: &str, name: &str) -> Result<NotebookEntry, String> {
  check_name(name)?;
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
  if let Err(error) = sync_image_index_after_rename(&root, &path, &target, kind == "folder") {
    log::warn!("重命名后同步图片索引失败：{error}");
  }
  Ok(entry_for(&target, Path::new(&root), kind))
}

fn sync_image_index_after_rename(
  root: &str,
  old_path: &str,
  target: &Path,
  is_folder: bool,
) -> Result<(), String> {
  let root_path = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let new_path = target
    .strip_prefix(&root_path)
    .map_err(|_| "目标路径不在笔记区内".to_string())?
    .to_string_lossy()
    .replace('\\', "/");
  if is_folder {
    let mut files = Vec::new();
    collect_note_files(target, &mut files)?;
    for file in files {
      if !is_markdown_file(&file) {
        continue;
      }
      let relative = match file.strip_prefix(target) {
        Ok(value) => value.to_string_lossy().replace('\\', "/"),
        Err(_) => continue,
      };
      let old_note = format!("{}/{}", old_path.replace('\\', "/"), relative);
      let new_note = format!("{}/{}", new_path, relative);
      image_index::move_note_references(&root_path, &old_note, &new_note, &[])?;
    }
  } else if is_markdown_file(target) {
    let old_note = old_path.replace('\\', "/");
    image_index::move_note_references(&root_path, &old_note, &new_path, &[])?;
  }
  Ok(())
}

#[tauri::command]
fn rename_entry(
  app: tauri::AppHandle,
  root: String,
  path: String,
  name: String,
) -> Result<NotebookEntry, String> {
  suppress_file_watch();
  #[cfg(target_os = "android")]
  {
    return android::rename(&app, &root, &path, &name);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    rename_entry_in(&root, &path, &name)
  }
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
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      if path.file_name().and_then(|n| n.to_str()).and_then(sync_conflict::original_path).is_some() {
        continue;
      }
      result.push(path);
    }
  }
  Ok(())
}

#[tauri::command]
fn move_folder(
  app: tauri::AppHandle,
  root: String,
  path: String,
  target_folder: String,
) -> Result<MovedFolder, String> {
  suppress_file_watch();
  #[cfg(target_os = "android")]
  {
    return android::move_folder(&app, &root, &path, &target_folder);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    move_folder_in(&root, &path, &target_folder)
  }
}

#[cfg(not(target_os = "android"))]
fn move_folder_in(
  root: &str,
  path: &str,
  target_folder: &str,
) -> Result<MovedFolder, String> {
  let root_path = fs::canonicalize(root).map_err(|error| format!("笔记区不可访问：{error}"))?;
  let source = safe_join(root, path)?;
  if !source.is_dir() {
    return Err("只能拖动文件夹".into());
  }
  let target_directory = safe_join(root, target_folder)?;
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

fn move_entry_in(root: &str, path: &str, target_folder: &str) -> Result<MovedNote, String> {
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

#[tauri::command]
fn move_entry(
  app: tauri::AppHandle,
  root: String,
  path: String,
  target_folder: String,
) -> Result<MovedNote, String> {
  suppress_file_watch();
  #[cfg(target_os = "android")]
  {
    return android::move_note(&app, &root, &path, &target_folder);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    move_entry_in(&root, &path, &target_folder)
  }
}
/// 恢复调用窗口自己的位置和尺寸，再显示并聚焦。
#[tauri::command]
fn reveal_main(
  window: tauri::WebviewWindow,
  width: Option<f64>,
  height: Option<f64>,
  x: Option<f64>,
  y: Option<f64>,
) -> Result<(), String> {
  if let (Some(width), Some(height)) = (width, height) {
    if width >= 900.0 && height >= 600.0 {
      let _ = window.set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)));
    }
  }
  if let (Some(x), Some(y)) = (x, y) {
    let _ = window.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y)));
  }
  window.show().map_err(|error| error.to_string())?;
  let _ = window.set_focus();
  Ok(())
}

#[tauri::command]
fn exit_app(window: tauri::WebviewWindow) -> Result<(), String> {
  // 前端已在 CloseRequested 中完成保存，不重复触发拦截；最后一个窗口销毁时 Tauri 自动退出。
  #[cfg(target_os = "windows")]
  return window.destroy().map_err(|e| e.to_string());
  #[cfg(not(target_os = "windows"))]
  {
    window.app_handle().exit(0);
    Ok(())
  }
}

/// 笔记区根的持久化。
///
/// 原先存在 WebView 的 localStorage 里，但重装 APK 后读到空值（存储被一起清掉），
/// 表现为每次启动都要重新选目录。改存到应用数据目录，与 WebView 存储生命周期解耦。
fn notebook_root_file(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|error| format!("应用数据目录不可用：{error}"))?;
  fs::create_dir_all(&dir).map_err(|error| format!("创建应用数据目录失败：{error}"))?;
  Ok(dir.join("notebook-root.json"))
}

#[tauri::command]
fn save_notebook_root(app: tauri::AppHandle, root: String) -> Result<(), String> {
  let file = notebook_root_file(&app)?;
  fs::write(&file, root).map_err(|error| format!("保存笔记区根失败：{error}"))
}

#[tauri::command]
fn load_notebook_root(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let file = notebook_root_file(&app)?;
  match fs::read_to_string(&file) {
    Ok(value) if !value.trim().is_empty() => Ok(Some(value)),
    Ok(_) => Ok(None),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(error) => Err(format!("读取笔记区根失败：{error}")),
  }
}

#[tauri::command]
fn delete_entry(app: tauri::AppHandle, root: String, path: String) -> Result<(), String> {
  suppress_file_watch();
  #[cfg(target_os = "android")]
  {
    return android::remove(&app, &root, &path);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    let absolute = safe_join(&root, &path)?;
    trash::delete(&absolute).map_err(|error| format!("移动到回收站失败：{error}"))
  }
}

/// 笔记文件的修改时间（毫秒），用于保存前检测外部修改（Syncthing 等）。
fn note_modified_at(path: &Path) -> Result<u64, String> {
  let metadata = fs::metadata(path).map_err(|error| format!("读取文件信息失败：{error}"))?;
  Ok(millis(metadata.modified()))
}

#[tauri::command]
fn note_modified(app: tauri::AppHandle, root: String, path: String) -> Result<u64, String> {
  #[cfg(target_os = "android")]
  {
    return android::modified(&app, &root, &path);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    let absolute = safe_join(&root, &path)?;
    note_modified_at(&absolute)
  }
}

/// 笔记内容规范化后的 SHA-256：统一行尾，并忽略 frontmatter 顶层 modified。
/// modified 只是版本时间，不应该反过来改变内容 hash（否则每次推进时间都会再次判为内容变化）。
fn normalized_note_hash(bytes: &[u8]) -> String {
  use sha2::{Digest, Sha256};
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
  let content = strip_frontmatter_modified(&normalized);
  let mut hasher = Sha256::new();
  hasher.update(&content);
  format!("{:x}", hasher.finalize())
}

fn trim_ascii_end(mut bytes: &[u8]) -> &[u8] {
  while matches!(bytes.last(), Some(b' ' | b'\t' | b'\r')) {
    bytes = &bytes[..bytes.len() - 1];
  }
  bytes
}

/// 只在开头 YAML frontmatter 内去掉顶层 modified 行；未闭合的 frontmatter 原样参与 hash。
fn strip_frontmatter_modified(bytes: &[u8]) -> Vec<u8> {
  let bom_len = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) { 3 } else { 0 };
  let content = &bytes[bom_len..];
  if !content.starts_with(b"---\n") {
    return bytes.to_vec();
  }
  let mut out = Vec::with_capacity(bytes.len());
  out.extend_from_slice(&bytes[..bom_len]);
  out.extend_from_slice(b"---\n");
  let mut position = 4;
  while position < content.len() {
    let newline = content[position..].iter().position(|byte| *byte == b'\n');
    let end = newline.map(|offset| position + offset + 1).unwrap_or(content.len());
    let line = &content[position..end];
    let without_newline = line.strip_suffix(b"\n").unwrap_or(line);
    if trim_ascii_end(without_newline) == b"---" {
      out.extend_from_slice(line);
      out.extend_from_slice(&content[end..]);
      return out;
    }
    let modified = without_newline.starts_with(b"modified:")
      || without_newline.starts_with(b"\"modified\":")
      || without_newline.starts_with(b"'modified':");
    if !modified {
      out.extend_from_slice(line);
    }
    position = end;
  }
  bytes.to_vec()
}

/// 笔记文件内容的 SHA-256（十六进制）。保存前用它判断内容是否真的被外部改过。
fn note_hash_at(path: &Path) -> Result<String, String> {
  let bytes = fs::read(path).map_err(|error| format!("读取文件失败：{error}"))?;
  Ok(normalized_note_hash(&bytes))
}

#[tauri::command]
fn note_hash(app: tauri::AppHandle, root: String, path: String) -> Result<String, String> {
  #[cfg(target_os = "android")]
  {
    return android::hash(&app, &root, &path);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = &app;
    let absolute = safe_join(&root, &path)?;
    note_hash_at(&absolute)
  }
}

/// 保存前对将写入的内容算规范化哈希，不必再多读一次磁盘。
#[tauri::command]
fn note_hash_text(content: String) -> String {
  normalized_note_hash(content.as_bytes())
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
  // Android 没有"在文件管理器中定位"这个概念（文件在 SAF 里，不是普通路径）
  #[cfg(target_os = "android")]
  {
    let _ = absolute;
    return Err("Android 暂不支持在文件管理器中定位".into());
  }
  #[cfg(not(target_os = "android"))]
  Ok(())
}

#[cfg(target_os = "android")]
mod image_protocol {
  use super::*;
  use base64::engine::general_purpose::URL_SAFE_NO_PAD;
  use tauri::http::Response;

  fn percent_decode(value: &str) -> Vec<u8> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
      if bytes[index] == b'%' && index + 2 < bytes.len() {
        let high = (bytes[index + 1] as char).to_digit(16);
        let low = (bytes[index + 2] as char).to_digit(16);
        if let (Some(high), Some(low)) = (high, low) {
          out.push((high * 16 + low) as u8);
          index += 3;
          continue;
        }
      }
      out.push(bytes[index]);
      index += 1;
    }
    out
  }

  fn mime_for(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
      "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
      "image/jpeg"
    } else if lower.ends_with(".gif") {
      "image/gif"
    } else if lower.ends_with(".webp") {
      "image/webp"
    } else if lower.ends_with(".svg") {
      "image/svg+xml"
    } else if lower.ends_with(".avif") {
      "image/avif"
    } else if lower.ends_with(".bmp") {
      "image/bmp"
    } else {
      "application/octet-stream"
    }
  }

  fn respond(status: u16, body: Vec<u8>, mime: &str) -> Response<Vec<u8>> {
    Response::builder()
      .status(status)
      .header("content-type", mime)
      .header("cache-control", "max-age=5")
      .body(body)
      .unwrap()
  }

  /// 从请求 URI 里取出 base64url(JSON{r,n,s}) 并读图。
  ///
  /// 为什么把「笔记路径 + 图片 src」交给 Rust 解析而不是前端：
  /// 相对路径归一化（../../.img/x.png、编码、绝对路径）这套逻辑本来就在 Rust 里，
  /// 前端只负责拼一个 URL，避免两边各写一份解析规则。
  pub fn handle(app: &tauri::AppHandle, uri: &str) -> Response<Vec<u8>> {
    let path = match uri.split("localhost").nth(1) {
      Some(value) => value.trim_start_matches('/'),
      None => return respond(400, Vec::new(), "text/plain"),
    };
    let decoded = percent_decode(path);
    let json = match URL_SAFE_NO_PAD.decode(&decoded) {
      Ok(value) => value,
      Err(error) => return respond(400, error.to_string().into_bytes(), "text/plain"),
    };
    let payload: serde_json::Value = match serde_json::from_slice(&json) {
      Ok(value) => value,
      Err(error) => return respond(400, error.to_string().into_bytes(), "text/plain"),
    };
    let root = payload["r"].as_str().unwrap_or_default();
    let note = payload["n"].as_str().unwrap_or_default();
    let src = payload["s"].as_str().unwrap_or_default();

    let workspace = match workspace_image_path(note, src) {
      Ok(value) => value,
      Err(error) => return respond(400, error.into_bytes(), "text/plain"),
    };
    match android::read_bytes(app, root, &workspace) {
      Ok(bytes) => respond(200, bytes, mime_for(&workspace)),
      Err(error) => respond(404, error.into_bytes(), "text/plain"),
    }
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "windows")]
  migrate_app_data_dir();
  #[allow(unused_mut)]
  let mut builder = tauri::Builder::default();
  #[cfg(target_os = "windows")]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
      // 单实例插件在 Windows 消息回调内执行；必须先返回，不能在此同步创建 WebView2。
      let app = app.clone();
      tauri::async_runtime::spawn_blocking(move || {
        let paths = markdown_paths_from_args(&args, Some(Path::new(&cwd)));
        if let Err(error) = desktop_windows::activate(&app, paths) {
          log::error!("唤起窗口失败：{error}");
        }
      });
    })).on_window_event(|window, event| {
      if matches!(event, tauri::WindowEvent::Destroyed) {
        file_watch::closed(window.app_handle(), window.label());
      }
    });
  }
  #[cfg(not(any(target_os = "android", target_os = "windows")))]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
      let paths = markdown_paths_from_args(&args, Some(Path::new(&cwd)));
      if !paths.is_empty() {
        queue_pending_open_files(paths);
        let _ = app.emit("open-file-request", ());
      }
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
      }
    }));
  }
  builder = builder.plugin(tauri_plugin_clipboard_manager::init());

  #[cfg(target_os = "android")]
  {
    builder = builder
      .plugin(tauri_plugin_android_fs::init())
      // 图片：SAF 下没有 asset 协议可用的真实路径，改用自定义协议按 URI 读字节
      .register_asynchronous_uri_scheme_protocol("mdimg", |context, request, responder| {
        let handle = context.app_handle().clone();
        let uri = request.uri().to_string();
        std::thread::spawn(move || {
          responder.respond(image_protocol::handle(&handle, &uri));
        });
      });
  }

  let context = tauri::generate_context!();
  // 只在 Windows 将 main 作为模板，避免带文件冷启动时 Tauri 在 setup 前自动建主窗口。
  #[cfg(target_os = "windows")]
  let context = {
    let mut context = context;
    for config in &mut context.config_mut().app.windows {
      config.create = false;
    }
    context
  };
  builder
    .setup(|app| {
      #[cfg(not(target_os = "android"))]
      {
        let current_dir = std::env::current_dir().ok();
        let args: Vec<String> = std::env::args().skip(1).collect();
        let paths = markdown_paths_from_args(&args, current_dir.as_deref());
        #[cfg(target_os = "windows")]
        desktop_windows::activate(app.handle(), paths).map_err(std::io::Error::other)?;
        #[cfg(not(target_os = "windows"))]
        if !paths.is_empty() {
          queue_pending_open_files(paths);
          let _ = app.emit("open-file-request", ());
        }
      }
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
      open_text_file,
      take_pending_open_files,
      #[cfg(target_os = "windows")]
      desktop_windows::open_notebook_window,
      read_markdown_file,
      write_markdown_file,
      create_notebook,
      scan_notebook,
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      sync_conflict::read_sync_conflict,
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      sync_conflict::sync_conflict_source_exists,
      #[cfg(any(target_os = "windows", target_os = "linux"))]
      sync_conflict::resolve_sync_conflict,
      start_notebook_watch,
      stop_notebook_watch,
      set_external_watch_files,
      read_note,
      write_note,
      read_workspace_file,
      write_workspace_file,
      save_notebook_image,
      pick_notebook_image,
      pick_notebook_image_android,
      save_notebook_image_from_uri_android,
      rename_notebook_image,
      copy_notebook_image,
      copy_text,
      is_debug_build,
      update_image_references,
      apply_note_path_moves,
      repair_broken_image_links,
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
      note_hash_text,
      save_notebook_root,
      load_notebook_root,
      list_workspace_files
    ])
    .run(context)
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
    let value = note_modified_at(&note).unwrap();
    assert!(value > 0);
    // 不存在的文件要报错（前端会吞掉并当作“无法比对”）
    assert!(note_modified_at(&root.join("没有.md")).is_err());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn command_line_open_accepts_only_markdown_files() {
    let root = temp_dir();
    let markdown = root.join("笔记.md");
    let other = root.join("note.txt");
    fs::write(&markdown, "# note").unwrap();
    fs::write(&other, "plain").unwrap();
    let args = vec![
      "笔记.md".to_string(),
      markdown.to_string_lossy().to_string(),
      other.to_string_lossy().to_string(),
      "--flag".to_string(),
    ];
    let paths = markdown_paths_from_args(&args, Some(&root));
    assert_eq!(paths.len(), 1);
    assert!(Path::new(&paths[0]).is_absolute());
    assert_eq!(fs::canonicalize(&paths[0]).unwrap(), fs::canonicalize(&markdown).unwrap());
    #[cfg(target_os = "windows")]
    assert!(!paths[0].starts_with(r"\\?\"));
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn detects_text_files() {
    assert!(is_text_file(Path::new("a.md")));
    assert!(is_text_file(Path::new("a.MARKDOWN")));
    assert!(is_text_file(Path::new("a.txt")));
    assert!(is_text_file(Path::new("a.json")));
    assert!(is_text_file(Path::new("a.xml")));
    assert!(!is_text_file(Path::new("a.png")));
    assert!(!is_text_file(Path::new("a.exe")));
    assert!(!is_text_file(Path::new("a")));
  }

  #[test]
  fn lists_workspace_files_in_dir() {
    let root = temp_dir();
    fs::create_dir_all(root.join(".mdynote").join("mold")).unwrap();
    fs::write(root.join(".mdynote").join("mold").join("b.md"), "b").unwrap();
    fs::write(root.join(".mdynote").join("mold").join("a.md"), "a").unwrap();
    fs::write(root.join(".mdynote").join("mold").join("x.txt"), "x").unwrap();
    let names = list_workspace_files_in(
      &root.to_string_lossy(),
      ".mdynote/mold",
    )
    .unwrap();
    assert_eq!(names, vec!["a.md", "b.md"]);
    let empty = list_workspace_files_in(&root.to_string_lossy(), ".mdynote/none").unwrap();
    assert!(empty.is_empty());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn hashes_note_content() {
    let root = temp_dir();
    let note = root.join("哈希.md");
    fs::write(&note, "内容一").unwrap();
    let first = note_hash_at(&note).unwrap();
    assert_eq!(first.len(), 64);
    // 内容不变 → 哈希不变；只改 mtime 不影响
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(&note, "内容一").unwrap();
    let same = note_hash_at(&note).unwrap();
    assert_eq!(first, same);
    // 只有换行符不同（CRLF vs LF）不算内容变化
    fs::write(&note, "内容一\r\n第二行\r\n").unwrap();
    let crlf = note_hash_at(&note).unwrap();
    fs::write(&note, "内容一\n第二行\n").unwrap();
    let lf = note_hash_at(&note).unwrap();
    assert_eq!(crlf, lf);
    // 内容变了 → 哈希变化
    fs::write(&note, "内容二").unwrap();
    let changed = note_hash_at(&note).unwrap();
    assert_ne!(first, changed);
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn hashes_text_with_normalized_line_endings() {
    let lf = note_hash_text("内容一\n第二行\n".into());
    let crlf = note_hash_text("内容一\r\n第二行\r\n".into());
    assert_eq!(lf, crlf);
    assert_eq!(lf.len(), 64);
    assert_ne!(lf, note_hash_text("内容一\n第二行".into()));
  }

  #[test]
  fn ignores_frontmatter_modified_in_note_hash() {
    let without = note_hash_text("---\ntitle: x\nid: a\n---\n\n正文\n".into());
    let with = note_hash_text(
      "---\ntitle: x\nmodified: 2026-12-25T13:27:43+08:00\nid: a\n---\n\n正文\n".into(),
    );
    assert_eq!(without, with);
    assert_ne!(
      with,
      note_hash_text(
        "---\ntitle: x\nmodified: 2026-12-25T13:27:43+08:00\nid: a\n---\n\n正文2\n".into()
      )
    );
    // body 里的同名行不是 frontmatter 字段，必须照常参与 hash。
    assert_ne!(
      note_hash_text("正文\nmodified: 一\n".into()),
      note_hash_text("正文\nmodified: 二\n".into())
    );
  }

  #[test]
  fn scans_notes_and_writes_files() {
    let root = temp_dir();
    let note = root.join("第一篇.md");
    fs::write(
      &note,
      "---\ntitle: 颜色与字号\nid: note-1\nmodified: 2026-12-25T13:27:43+08:00\n---\n\n正文",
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
    assert_eq!(
      entry.header_modified.as_deref(),
      Some("2026-12-25T13:27:43+08:00")
    );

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
    let created = create_note_in(&root_text, "", "新笔记").unwrap();
    assert_eq!(created.kind, "note");
    assert!(root.join("新笔记.md").exists());

    write_note_in(&root_text, &created.path, "hello").unwrap();
    assert_eq!(fs::read_to_string(root.join("新笔记.md")).unwrap(), "hello");

    let renamed = rename_entry_in(&root_text, &created.path, "改名").unwrap();
    assert!(root.join("改名.md").exists());
    assert_eq!(renamed.title, "改名");

    let root_text = root.to_string_lossy().to_string();
    let renamed_asset = rename_entry_in(&root_text, "资料.json", "资料改.json").unwrap();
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
    let moved = move_folder_in(&root_text, "a", "b").unwrap();
    assert_eq!(moved.entry.path, "b/a");
    assert_eq!(moved.notes.len(), 1);
    assert_eq!(moved.notes[0].old_path, "a/sub/note.md");
    assert_eq!(moved.notes[0].new_path, "b/a/sub/note.md");
    assert_eq!(moved.notes[0].links.len(), 1);
    assert_eq!(
      fs::read_to_string(root.join("b/a/sub/note.md")).unwrap(),
      "![x](../../../.img/2026/x.png)\n"
    );

    let error = move_folder_in(&root_text, "b/a", "b/a/sub").unwrap_err();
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

  #[cfg(target_os = "windows")]
  #[test]
  fn unchanged_saves_preserve_file_times() {
    let root = temp_dir();
    let path = root.join("test.md");
    let dir = root.to_str().unwrap();
    assert!(write_note_in(dir, "test.md", "").unwrap());
    assert!(write_note_in(dir, "test.md", "abc").unwrap());
    let stamp = UNIX_EPOCH + std::time::Duration::from_secs(1700000000);
    fs::File::options().write(true).open(&path).unwrap().set_modified(stamp).unwrap();
    assert!(!write_note_in(dir, "test.md", "abc").unwrap());
    write_markdown_file(path.to_string_lossy().into_owned(), "abc".into()).unwrap();
    assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), stamp);
    assert!(write_note_in(dir, "test.md", "xyz").unwrap());
    assert_eq!(fs::read_to_string(&path).unwrap(), "xyz");
    let ui = root.join("state.json");
    fs::write(&ui, r#"{"a":1,"b":2}"#).unwrap();
    assert!(!write_if_changed(&ui, r#"{ "b":2, "a":1 }"#, true).unwrap());
    assert!(write_if_changed(&ui, r#"{"a":2,"b":2}"#, true).unwrap());
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn reads_and_writes_standalone_markdown_files() {
    let root = temp_dir();
    let file = root.join("独立文件.md");
    fs::write(&file, "# 原标题\n").unwrap();

    assert_eq!(read_markdown_file_at(&file).unwrap(), "# 原标题\n");
    assert_eq!(
      read_markdown_file_at(&file).unwrap(),
      "# 原标题\n"
    );
    write_markdown_file(file.to_string_lossy().to_string(), "# 新标题\n".into()).unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), "# 新标题\n");

    // txt / json 等纯文本现在也允许读写（按纯文本打开）
    let txt = root.join("note.txt");
    fs::write(&txt, "plain").unwrap();
    assert_eq!(read_markdown_file_at(&txt).unwrap(), "plain");
    write_markdown_file(txt.to_string_lossy().to_string(), "plain2".into()).unwrap();
    assert_eq!(fs::read_to_string(&txt).unwrap(), "plain2");
    let json = root.join("data.json");
    fs::write(&json, "{}").unwrap();
    assert_eq!(read_markdown_file_at(&json).unwrap(), "{}");
    // 二进制/未知格式拒绝
    let png = root.join("a.png");
    fs::write(&png, [0u8, 1, 2]).unwrap();
    assert!(read_markdown_file_at(&png).is_err());
    // 被外部删除的文件，手动保存可以按原路径重建
    let missing = root.join("missing.md");
    write_markdown_file(missing.to_string_lossy().to_string(), "重建".into()).unwrap();
    assert_eq!(fs::read_to_string(&missing).unwrap(), "重建");
    // 父目录不存在时仍然失败（不自动创建目录）
    assert!(write_markdown_file(
      root.join("no-dir").join("x.md").to_string_lossy().to_string(),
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
    let moved = move_entry_in(&root_text, "a/note.md", "b/c").unwrap();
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
      move_entry_in(&root_text, "b/c/note.md", "d").is_err(),
      "目标目录同名文件应拒绝移动"
    );

    assert!(
      move_entry_in(&root_text, "b", "d").is_err(),
      "只能移动笔记文件"
    );

    let same = move_entry_in(&root_text, "b/c/note.md", "b/c").unwrap();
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
    let moved = move_entry_in(&root_text, "a/note.md", "b").unwrap();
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

  #[test]
  fn apply_note_path_moves_rewrites_links_and_index_reference() {
    let root = temp_dir();
    fs::create_dir_all(root.join("old")).unwrap();
    fs::create_dir_all(root.join("new/deeper")).unwrap();
    fs::write(root.join("old/note.md"), "![x](../.img/2026/x.jpg)").unwrap();
    fs::create_dir_all(root.join(".img/2026")).unwrap();
    fs::write(root.join(".img/2026/x.jpg"), b"img").unwrap();
    image_index::register(
      &root,
      "old/note.md",
      ".img/2026/x.jpg",
      "x.jpg",
      "sha-x",
      "../.img/2026/x.jpg",
    )
    .unwrap();
    fs::rename(root.join("old/note.md"), root.join("new/deeper/note.md")).unwrap();

    apply_note_path_moves(
      root.to_string_lossy().to_string(),
      vec![NotePathMove {
        old_path: "old/note.md".into(),
        new_path: "new/deeper/note.md".into(),
      }],
    )
    .unwrap();

    let content = fs::read_to_string(root.join("new/deeper/note.md")).unwrap();
    assert_eq!(content, "![x](../../.img/2026/x.jpg)");
    let index = image_index::load(&root).unwrap();
    assert_eq!(index.images[0].references[0].note, "new/deeper/note.md");
    assert_eq!(index.images[0].references[0].link, "../../.img/2026/x.jpg");
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn direct_repair_fixes_broken_link_by_unique_image_filename() {
    let root = temp_dir();
    fs::create_dir_all(root.join("new/deeper")).unwrap();
    fs::create_dir_all(root.join(".img/2026")).unwrap();
    fs::write(root.join(".img/2026/装机.jpg"), b"img").unwrap();
    fs::write(
      root.join("new/deeper/note.md"),
      "![x](../.img/2026/装机.jpg)\n",
    )
    .unwrap();
    image_index::register(
      &root,
      "old/note.md",
      ".img/2026/装机.jpg",
      "装机.jpg",
      "sha-image",
      "../.img/2026/装机.jpg",
    )
    .unwrap();

    let fixed = repair_broken_image_links(root.to_string_lossy().to_string()).unwrap();
    assert_eq!(fixed, 1);
    let content = fs::read_to_string(root.join("new/deeper/note.md")).unwrap();
    assert!(content.contains("../../.img/2026/装机.jpg"));
    let index = image_index::load(&root).unwrap();
    let references = &index.images[0].references;
    assert_eq!(references.len(), 1);
    assert_eq!(references[0].note, "new/deeper/note.md");
    assert_eq!(references[0].link, "../../.img/2026/装机.jpg");
    fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn folder_rename_updates_index_note_paths() {
    let root = temp_dir();
    fs::create_dir_all(root.join("old")).unwrap();
    let saved = save_image_bytes(&root, "old/note.md", "20261129101421", "png", b"x").unwrap();
    fs::write(
      root.join("old/note.md"),
      format!("![x]({})\n", saved.path),
    )
    .unwrap();
    image_index::register(
      &root,
      "old/note.md",
      &saved.workspace_path,
      &saved.filename,
      &saved.id,
      &saved.path,
    )
    .unwrap();

    rename_entry_in(
      root.to_string_lossy().as_ref(),
      "old",
      "renamed",
    )
    .unwrap();
    let index = image_index::load(&root).unwrap();
    assert_eq!(index.images[0].references[0].note, "renamed/note.md");
    assert_eq!(index.images[0].references[0].link, saved.path);
    assert!(root.join("renamed/note.md").exists());
    fs::remove_dir_all(root).unwrap();
  }
}
