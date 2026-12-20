@echo off
rem One step for phone testing: rebuild the debug APK, install it on R17, launch it.
rem
rem Usage: rebuild-android-debug.bat [--no-build]
rem   (none)      rebuild (tsc + vite + Rust + Gradle), install, launch
rem   --no-build  skip compiling: install the last built APK and launch
rem
rem The device serial is FIXED to R17 (d6f98494) on purpose: other phones in the
rem house must never be touched by this script. No fallback to "the first device".
rem
rem Keep this file ASCII + CRLF (cmd parses .bat in the system ANSI codepage).
setlocal

call "%~dp0win-android-env.bat"

set "SERIAL=d6f98494"
set "APK=%~dp0..\apps\desktop\src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk"
set "PKG=com.mdynote.desktop.debug"
set "ACT=com.mdynote.desktop.MainActivity"

set "BUILD=1"
if /i "%1"=="--no-build" set "BUILD=0"

if "%BUILD%"=="1" (
  echo === rebuilding debug APK ===
  call "%~dp0build-android-debug.bat"
  if errorlevel 1 (
    echo [error] Build failed, not installing anything.
    exit /b 1
  )
)

if not exist "%APK%" (
  echo [error] APK not found: %APK%
  echo         Run scripts\build-android-debug.bat first.
  exit /b 1
)

rem Only R17: the serial must be listed as "device" (not "offline"/"unauthorized")
adb devices | findstr /C:"%SERIAL%" | findstr /C:"device" >nul
if errorlevel 1 (
  echo [error] R17 ^(%SERIAL%^) is not connected or not authorized. adb devices says:
  adb devices
  exit /b 1
)

echo [1/3] Installing APK on %SERIAL% ...
adb -s %SERIAL% install -r "%APK%"
if errorlevel 1 (
  echo [error] Install failed.
  exit /b 1
)

echo [2/3] Clearing logcat buffer ...
adb -s %SERIAL% logcat -c

echo [3/3] Launching ...
adb -s %SERIAL% shell am force-stop %PKG%
adb -s %SERIAL% shell am start -n %PKG%/%ACT%

echo.
echo Done. Debug app should be on screen (package %PKG%).
