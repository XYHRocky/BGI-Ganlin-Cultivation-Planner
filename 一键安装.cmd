@echo off
chcp 65001 >nul
title Ganlin Cultivation Planner
if not exist "%~dp0Install-Wizard.ps1" goto incomplete
if not exist "%~dp0source\manifest.json" goto incomplete
powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0Install-Wizard.ps1"
if errorlevel 2 exit /b 0
if errorlevel 1 exit /b 1
exit /b 0
:incomplete
echo 安装文件不完整，请右键 ZIP 安装包，选择全部解压，再打开一键安装。
pause
exit /b 1
