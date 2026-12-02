@echo off
setlocal
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d E:\workspace\markdown_note_editor
if not exist .tmpws mkdir .tmpws
cd .tmpws
call npm init -y >nul 2>nul
call npm install ws --no-audit --no-fund
