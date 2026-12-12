@echo off
setlocal
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. Install Node.js 18 or newer from https://nodejs.org/ and restart this application.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Keygen.ps1"
if errorlevel 1 pause
