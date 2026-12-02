@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm install -w @mdynote/desktop @tiptap/extension-file-handler@3.35.0 --save-exact --no-audit --no-fund
