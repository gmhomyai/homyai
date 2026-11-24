@echo off
setlocal
cd /d "%~dp0"
if exist "G:\KaraokeData\Songs" set "KARAOKE_LIBRARY_ROOT=G:\KaraokeData\Songs"
if exist "%~dp0runtime\node.exe" (
  set "NODE=%~dp0runtime\node.exe"
) else (
  set "NODE=node"
)
start "Karaoke Player Server" /min "%NODE%" "%~dp0server.mjs"
timeout /t 1 /nobreak >nul
start "Karaoke Player" http://localhost:8787/karaoke-player/
