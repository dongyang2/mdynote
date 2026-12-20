@echo off
rem ============================================================
rem  mdynote packaging entry (Windows)
rem
rem    scripts\pack.bat                 full: sync version, test, build
rem    scripts\pack.bat --skip-tests    build only
rem    scripts\pack.bat --keep-old      keep previous installers
rem
rem  Real work lives in pack.ps1 (same folder).
rem ============================================================
setlocal

rem %~dp0 must be captured before SHIFT, otherwise it no longer points at this script.
set "SCRIPT_DIR=%~dp0"

set "PATH=C:\Program Files\nodejs;%USERPROFILE%\.cargo\bin;%PATH%"

set "PS_ARGS="
:parse
if "%~1"=="" goto :run
if /i "%~1"=="--skip-tests" (set "PS_ARGS=%PS_ARGS% -SkipTests") else (
  if /i "%~1"=="-s" (set "PS_ARGS=%PS_ARGS% -SkipTests") else (
    if /i "%~1"=="--keep-old" (set "PS_ARGS=%PS_ARGS% -KeepOld") else (
      if /i "%~1"=="-k" (set "PS_ARGS=%PS_ARGS% -KeepOld") else (
        echo [pack] unknown option "%~1"
        echo [pack] usage: pack.bat [--skip-tests^|--keep-old]
        exit /b 2
      )
    )
  )
)
shift
goto :parse

:run
powershell -NoProfile -NoLogo -ExecutionPolicy Bypass -File "%SCRIPT_DIR%pack.ps1" %PS_ARGS%
exit /b %errorlevel%
