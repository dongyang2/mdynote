@echo off
setlocal
set "PATH=C:\Program Files\nodejs;C:\Users\Desk-5600G\.cargo\bin;%PATH%"
cd /d E:\workspace\markdown_note_editor
node -v
call npm --version
cargo --version
rustup show active-toolchain
