@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm install -w @mdynote/desktop @tiptap/extension-find-and-replace@3.35.0 --no-audit --no-fund
