//! Windows：冷启动在 setup 中建窗；后续请求不能在 WebView2 事件线程同步建窗。
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, utils::config::WindowConfig};

pub const MAIN: &str = "main";
pub const FILES: &str = "files";

fn target(paths: &[String]) -> &'static str {
  if paths.is_empty() { MAIN } else { FILES }
}

fn window_config(template: &WindowConfig, label: &str) -> WindowConfig {
  let mut config = template.clone();
  if label == FILES {
    config.label = FILES.into();
    config.url = WebviewUrl::App("index.html?files=1".into());
  }
  config
}

pub fn activate(app: &AppHandle, paths: Vec<String>) -> Result<(), String> {
  // 串行化查找和建窗，避免连续双击或菜单与新实例同时要求创建同一个 label。
  static OPEN: Mutex<()> = Mutex::new(());
  let _guard = OPEN.lock().map_err(|_| "窗口状态不可用")?;
  let label = target(&paths);
  super::queue_pending_open_files(paths);
  if let Some(window) = app.get_webview_window(label) {
    if label == FILES {
      app.emit_to(FILES, "open-file-request", ()).map_err(|e| e.to_string())?;
    }
    window.unminimize().map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    return window.set_focus().map_err(|e| e.to_string());
  }

  // 新窗口在前端注册监听后主动取队列，恢复尺寸后由 reveal_main 显示。
  let template = app.config().app.windows.iter().find(|c| c.label == MAIN)
    .ok_or("缺少主窗口配置")?;
  WebviewWindowBuilder::from_config(app, &window_config(template, label))
    .and_then(|builder| builder.build())
    .map(|_| ())
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_notebook_window(app: AppHandle) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || activate(&app, Vec::new()))
    .await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn main_cannot_drain_file_requests() {
    let path = r"C:\笔记.md".to_string();
    crate::queue_pending_open_files(vec![path.clone(), path.clone()]);
    assert!(crate::drain_open_files(MAIN).is_empty());
    assert_eq!(crate::drain_open_files(FILES), vec![path]);
    assert!(crate::drain_open_files(FILES).is_empty());
  }

  #[test]
  fn unc_paths_keep_the_network_share() {
    use std::path::Path;
    assert_eq!(crate::explorer_path(Path::new(r"\\?\UNC\server\docs\a.md")), Path::new(r"\\server\docs\a.md"));
  }

  #[test]
  fn launches_only_the_requested_window_without_mutating_the_template() {
    let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let template: WindowConfig = serde_json::from_value(config["app"]["windows"][0].clone()).unwrap();
    let files = window_config(&template, target(&[r"C:\笔记.md".into()]));
    assert_eq!(files.label, FILES);
    assert_eq!(files.url, WebviewUrl::App("index.html?files=1".into()));
    let main = window_config(&template, target(&[]));
    assert_eq!(main.label, MAIN);
    assert_eq!(main.url, WebviewUrl::App("index.html".into()));
    assert!(!files.visible && !main.visible);
  }
}
