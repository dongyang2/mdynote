@echo off
rem Build a signed RELEASE APK for the phone (arm64 only) and copy it to
rem   apps\desktop\src-tauri\target\release\bundle\android\mdynote_<version>_arm64-release.apk
rem
rem Signing: with the local Android debug keystore (decision "A", 2026-12-13):
rem   %USERPROFILE%\.android\debug.keystore, alias androiddebugkey, store/key pass "android"
rem Release package id is com.mdynote.desktop (debug builds carry the .debug suffix),
rem so it installs next to the debug app, not over it.
rem
rem Workaround for the Windows symlink restriction: this machine cannot create the
rem symbolic link the Tauri CLI needs, so let the CLI build the .so, copy it by hand,
rem then let Gradle package with the rust tasks excluded.
rem
rem Keep this file ASCII + CRLF (cmd parses .bat in the system ANSI codepage).
setlocal

call "%~dp0win-android-env.bat"

cd /d E:\workspace\markdown_note_editor\apps\desktop

rem The mobile shell is selected at build time by VITE_MOBILE=1.
set "VITE_MOBILE=1"

set "ARCH=arm64"
if not "%1"=="" set "ARCH=%1"
if /i not "%ARCH%"=="arm64" (
  echo [error] Only arm64 is supported now. Got "%ARCH%".
  exit /b 1
)

set "SO=src-tauri\target\aarch64-linux-android\release\libmdynote_lib.so"
set "ABI=arm64-v8a"
set "JNILIBS=src-tauri\gen\android\app\src\main\jniLibs\%ABI%"

echo [1/5] Building frontend + Rust library in RELEASE mode...
rem Delete the old library first: the frontend is embedded in the .so at compile
rem time, so a stale file would silently package the previous UI.
if exist "%SO%" del /q "%SO%"
call npx tauri android build --apk -t aarch64

if not exist "%SO%" (
  echo [error] Rust library was not produced: %SO%
  exit /b 1
)

echo.
echo [2/5] Copying Rust library into jniLibs\%ABI%...
rem Drop other ABIs: leftover .so files from previous builds would be packaged too.
if exist "src-tauri\gen\android\app\src\main\jniLibs" rmdir /s /q "src-tauri\gen\android\app\src\main\jniLibs"
mkdir "%JNILIBS%"
copy /Y "%SO%" "%JNILIBS%\libmdynote_lib.so" >nul
if errorlevel 1 (
  echo [error] Copy failed.
  exit /b 1
)

echo [3/5] Syncing launcher icon from src-tauri\icons\android...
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

echo [4/5] Packaging unsigned release APK with Gradle (rust tasks excluded)...
cd src-tauri\gen\android
if exist app\build\outputs\apk\universal\release\app-universal-release-unsigned.apk del /q app\build\outputs\apk\universal\release\app-universal-release-unsigned.apk
if exist app\build\outputs\apk\universal\release\app-universal-release.apk del /q app\build\outputs\apk\universal\release\app-universal-release.apk
call gradlew.bat --console=plain :app:assembleUniversalRelease -x :app:rustBuildUniversalRelease -x :app:rustBuildArm64Release -x :app:rustBuildX86_64Release
if errorlevel 1 exit /b %errorlevel%

echo [5/5] Aligning + signing with the debug keystore...
set "BUILDTOOLS="
for /d %%d in ("%ANDROID_HOME%\build-tools\*") do set "BUILDTOOLS=%%~fd"
if not defined BUILDTOOLS (
  echo [error] Android build-tools not found under %ANDROID_HOME%
  exit /b 1
)

set "UNSIGNED=app\build\outputs\apk\universal\release\app-universal-release-unsigned.apk"
set "ALIGNED=app\build\outputs\apk\universal\release\app-universal-release-aligned.apk"
if not exist "%UNSIGNED%" (
  echo [error] Unsigned release APK not found: %UNSIGNED%
  exit /b 1
)
if exist "%ALIGNED%" del /q "%ALIGNED%"
call "%BUILDTOOLS%\zipalign.exe" -p -f 4 "%UNSIGNED%" "%ALIGNED%"
if errorlevel 1 (
  echo [error] zipalign failed.
  exit /b 1
)

set "KS=%USERPROFILE%\.android\debug.keystore"
if not exist "%KS%" (
  echo [error] Debug keystore not found: %KS%
  exit /b 1
)

for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Content -Raw '%~dp0..\apps\desktop\src-tauri\tauri.conf.json' | ConvertFrom-Json).version"`) do set "APPVER=%%v"
if not defined APPVER (
  echo [error] Could not read version from tauri.conf.json
  exit /b 1
)

set "OUTDIR=..\..\target\release\bundle\android"
if not exist "%OUTDIR%" mkdir "%OUTDIR%"
set "OUTAPK=%OUTDIR%\mdynote_%APPVER%_arm64-release.apk"
if exist "%OUTAPK%" del /q "%OUTAPK%"
call "%BUILDTOOLS%\apksigner.bat" sign --ks "%KS%" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out "%OUTAPK%" "%ALIGNED%"
if errorlevel 1 (
  echo [error] apksigner failed.
  exit /b 1
)

echo.
echo [verify]
call "%BUILDTOOLS%\apksigner.bat" verify --print-certs "%OUTAPK%"
if errorlevel 1 (
  echo [error] Signature verification failed.
  exit /b 1
)

echo.
echo APK (release, signed): apps\desktop\src-tauri\target\release\bundle\android\mdynote_%APPVER%_arm64-release.apk
