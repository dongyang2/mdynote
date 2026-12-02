@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm install -w @mdynote/desktop -D @types/katex --no-audit --no-fund
