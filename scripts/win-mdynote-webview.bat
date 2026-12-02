@echo off
setlocal EnableExtensions

rem ---------------------------------------------------------------
rem mdynote WebView2 launch helper (Windows)
rem
rem The app itself now fixes the WebView2 flag in
rem apps\desktop\src-tauri\tauri.conf.json:
rem   "additionalBrowserArgs": "--disable-gpu-compositing"
rem so every launch (tauri dev, double-click, packaged installer)
rem turns off the GPU compositor and the mouse pointer stays stable.
rem
rem This script only overrides that flag for experiments via the
rem WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS environment variable.
rem
rem Usage:
rem   scripts\win-mdynote-webview.bat [preset] [dev^|exe]
rem
rem   (no preset)  = keep the flag from tauri.conf.json (normal use)
rem   nogpu        = override with --disable-gpu (heavier fallback)
rem   nodcomp      = override with --disable-direct-composition (experiment)
rem   dev (default)= npx tauri dev, rebuilds then runs
rem   exe          = run the current debug exe; needs Vite on 5173
rem
rem To reproduce the pointer flicker on purpose, delete/comment the
rem additionalBrowserArgs line in tauri.conf.json and rebuild.
rem ---------------------------------------------------------------

set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%PATH%"
set "REPO=E:\workspace\markdown_note_editor"

set "MODE=%~1"
if not defined MODE set "MODE=fixed"
set "TARGET=%~2"
if not defined TARGET set "TARGET=dev"

set "ARGS="
if /i "%MODE%"=="fixed" set "ARGS="
if /i "%MODE%"=="nogpu" set "ARGS=--disable-gpu"
if /i "%MODE%"=="nodcomp" set "ARGS=--disable-direct-composition"
if "%MODE:~0,2%"=="--" (
  set "ARGS=%*"
  set "TARGET=dev"
)

if defined ARGS (
  set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=%ARGS%"
) else (
  set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="
)

echo [mdynote] mode=%MODE% target=%TARGET%
if defined ARGS (
  echo [mdynote] override WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=%ARGS%
) else (
  echo [mdynote] using tauri.conf.json additionalBrowserArgs ^(--disable-gpu-compositing^)
)
echo.

cd /d "%REPO%\apps\desktop"

if /i "%TARGET%"=="exe" goto :run_exe
if /i "%TARGET%"=="dev" goto :run_dev
echo [mdynote] unknown target "%TARGET%" - use dev or exe
exit /b 1

:run_dev
call npx tauri dev
exit /b %errorlevel%

:run_exe
if not exist "%REPO%\apps\desktop\src-tauri\target\debug\mdynote.exe" (
  echo [mdynote] %REPO%\apps\desktop\src-tauri\target\debug\mdynote.exe not found.
  echo [mdynote] run "npx tauri dev" once first, then relaunch with exe.
  exit /b 1
)
netstat -ano | findstr ":5173" | findstr "LISTENING" >nul
if errorlevel 1 (
  echo [mdynote] port 5173 is not listening: exe mode would show ERR_CONNECTION_REFUSED.
  echo [mdynote] start "npm run dev" in apps\desktop first, or use the dev target.
  exit /b 1
)
start "" "%REPO%\apps\desktop\src-tauri\target\debug\mdynote.exe"
exit /b 0
