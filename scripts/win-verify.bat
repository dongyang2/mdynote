@echo off
setlocal
set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%PATH%"
cd /d E:\workspace\markdown_note_editor
call npm run typecheck
if errorlevel 1 exit /b %errorlevel%
call npm test
if errorlevel 1 exit /b %errorlevel%
call npm run build
