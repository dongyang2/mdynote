@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
if exist apps\desktop\node_modules\@tiptap\core rmdir /s /q apps\desktop\node_modules\@tiptap\core
call npm install --no-audit --no-fund
