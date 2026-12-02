@echo off
setlocal
set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%PATH%"
cd /d E:\workspace\markdown_note_editor\apps\desktop
call npx tauri init --ci --app-name mdynote --window-title mdynote --frontend-dist ../dist --dev-url http://localhost:5173 --before-dev-command "npm run dev" --before-build-command "npm run build"
