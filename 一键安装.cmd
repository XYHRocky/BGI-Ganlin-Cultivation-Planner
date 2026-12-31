@echo off
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Local.ps1" -OfferDesktop
if errorlevel 1 echo Installation failed. Please read the error above.
pause

