@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
if exist apps\desktop\node_modules\@tiptap\core rmdir /s /q apps\desktop\node_modules\@tiptap\core
call npm install -w @mdynote/desktop @tiptap/core@3.35.0 --save-exact --no-audit --no-fund --force
