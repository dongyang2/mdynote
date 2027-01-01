@echo off
rem Shared Android toolchain environment for the win-android-*.bat scripts.
rem
rem Why this exists: cmd.exe launched from WSL does NOT inherit Windows user-level
rem env vars, so they must be set explicitly here. This file intentionally has NO
rem `setlocal`, so the variables stay visible to whatever runs after `call`.
rem
rem Keep this file ASCII-only: cmd.exe parses .bat in the system ANSI codepage,
rem and UTF-8 comments break the script.

set "JAVA_HOME=E:\Env\android\Android Studio\jbr"
set "ANDROID_HOME=E:\Env\android\SDK"
set "NDK_HOME=E:\Env\android\SDK\ndk\30.0.16248370"
rem Android user home (.android) and Gradle cache were moved to E: to free space on C:.
set "ANDROID_USER_HOME=E:\Env\android\.android"
set "ANDROID_AVD_HOME=E:\Env\android\.android\avd"
set "GRADLE_USER_HOME=E:\Env\android\.gradle"
set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"
