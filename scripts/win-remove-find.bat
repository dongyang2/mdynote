@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm uninstall -w @mdynote/desktop @tiptap/extension-find-and-replace --no-audit --no-fund
