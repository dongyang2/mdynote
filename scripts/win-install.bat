@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
if exist node_modules rmdir /s /q node_modules
call npm install --no-audit --no-fund
if errorlevel 1 exit /b %errorlevel%
call npm --version
