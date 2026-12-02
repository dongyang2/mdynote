@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm install -w @mdynote/desktop @tiptap/extension-mathematics@3.35.1 katex@^0.16.4 --no-audit --no-fund
