@echo off
rem Build a DEBUG APK of the mobile shell for the phone (arm64) - local testing only.
rem Not for delivery: use pack-android-release.bat for the signed release build.
rem
rem Same symlink workaround as pack-android-release.bat: this machine cannot create
rem the symbolic link the Tauri CLI needs, so let the CLI build the .so, copy it by
rem hand, then let Gradle package with the rust tasks excluded.
rem
rem Output:
rem   apps\desktop\src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk
rem   (also copied to target\release\bundle\android\mdynote_<version>_arm64-debug.apk)
rem
rem Keep this file ASCII + CRLF (cmd parses .bat in the system ANSI codepage).
setlocal

call "%~dp0win-android-env.bat"

cd /d "%~dp0..\apps\desktop"

rem Clear any inherited value, then force the mobile shell.
set "VITE_MOBILE="
set "VITE_MOBILE=1"

set "SO=src-tauri\target\aarch64-linux-android\debug\libmdynote_lib.so"
set "JNILIBS=src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a"

echo [1/4] Building frontend + Rust library (debug, mobile)...
rem Delete the old library first: if the Rust build fails, the stale .so would
rem still be there and the existence check below would go unnoticed.
if exist "%SO%" del /q "%SO%"
call npx tauri android build --debug -t aarch64

if not exist "%SO%" (
  echo [error] Rust library was not produced: %SO%
  exit /b 1
)

echo.
echo [2/4] Copying Rust library into jniLibs\arm64-v8a...
rem Drop other ABIs: leftover .so files from previous builds get packaged too.
if exist "src-tauri\gen\android\app\src\main\jniLibs" rmdir /s /q "src-tauri\gen\android\app\src\main\jniLibs"
mkdir "%JNILIBS%"
copy /Y "%SO%" "%JNILIBS%\libmdynote_lib.so" >nul
if errorlevel 1 (
  echo [error] Copy failed.
  exit /b 1
)

echo.
echo [3/4] Syncing launcher icon from src-tauri\icons\android...
set "RES=src-tauri\gen\android\app\src\main\res"
set "ICONS=src-tauri\icons\android"
for %%d in (mdpi hdpi xhdpi xxhdpi xxxhdpi) do (
  xcopy /Y /I "%ICONS%\mipmap-%%d\*.png" "%RES%\mipmap-%%d" >nul
  if errorlevel 1 (
    echo [error] Icon copy failed: mipmap-%%d
    exit /b 1
  )
)
xcopy /Y /I "%ICONS%\mipmap-anydpi-v26\*" "%RES%\mipmap-anydpi-v26" >nul
xcopy /Y /I "%ICONS%\values\*" "%RES%\values" >nul

echo.
echo [4/4] Packaging debug APK with Gradle (rust tasks excluded)...
cd src-tauri\gen\android
if exist app\build\outputs\apk\universal\debug\app-universal-debug.apk (
  del /q app\build\outputs\apk\universal\debug\app-universal-debug.apk
)
call gradlew.bat --console=plain :app:assembleUniversalDebug -x :app:rustBuildUniversalDebug -x :app:rustBuildArm64Debug -x :app:rustBuildX86_64Debug
if errorlevel 1 exit /b %errorlevel%

rem ---- versioned copy: so two builds are never confused ----
for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Content -Raw '%~dp0..\apps\desktop\src-tauri\tauri.conf.json' | ConvertFrom-Json).version"`) do set "APPVER=%%v"
if not defined APPVER (
  echo [error] Could not read version from tauri.conf.json
  exit /b 1
)
set "OUTDIR=..\..\target\release\bundle\android"
if not exist "%OUTDIR%" mkdir "%OUTDIR%"
set "OUTAPK=%OUTDIR%\mdynote_%APPVER%_arm64-debug.apk"
copy /Y "app\build\outputs\apk\universal\debug\app-universal-debug.apk" "%OUTAPK%" >nul
if errorlevel 1 (
  echo [error] Failed to copy APK to %OUTAPK%
  exit /b 1
)

echo.
echo APK (debug): apps\desktop\src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk
echo APK (versioned): apps\desktop\src-tauri\target\release\bundle\android\mdynote_%APPVER%_arm64-debug.apk
