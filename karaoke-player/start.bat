@echo off
setlocal
cd /d "%~dp0"
if exist "G:\KaraokeData\Songs" set "KARAOKE_LIBRARY_ROOT=G:\KaraokeData\Songs"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
start "Karaoke Player Server" /min wscript.exe "%~dp0auto-start.vbs"
timeout /t 1 /nobreak >nul
start "Karaoke Player" http://localhost:8787/karaoke-player/
