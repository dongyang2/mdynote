@echo off
setlocal
set "PATH=C:\Users\Desk-5600G\.cargo\bin;%PATH%"
cd /d E:\workspace\markdown_note_editor\apps\desktop\src-tauri
cargo test --no-default-features
