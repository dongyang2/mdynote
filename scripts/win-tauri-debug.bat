@echo off
setlocal
set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%PATH%"
set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9224"
cd /d E:\workspace\markdown_note_editor
call npx tauri dev
