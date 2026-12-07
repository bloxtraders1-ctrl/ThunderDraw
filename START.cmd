@echo off
setlocal
cd /d "%~dp0"
set "THUNDERDRAW_PORT=50444"
node replay.cjs
if errorlevel 1 pause
