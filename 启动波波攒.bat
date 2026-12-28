@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node.js。
  pause
  exit /b 1
)
node tools\launch-game.js
if errorlevel 1 pause
