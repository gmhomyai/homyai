@echo off
setlocal EnableExtensions
set "SCRIPT_DIR=%~dp0"
cd /d "%SCRIPT_DIR%"

set "NODE_EXE="
if exist "%SCRIPT_DIR%..\runtime\node.exe" set "NODE_EXE=%SCRIPT_DIR%..\runtime\node.exe"
if not defined NODE_EXE for %%N in (node.exe) do if not "%%~$PATH:N"=="" set "NODE_EXE=%%~$PATH:N"
if not defined NODE_EXE (
  echo ไม่พบ Node.js กรุณาติดตั้ง Node.js หรือใช้ชุด Portable ที่มี runtime\node.exe
  pause
  exit /b 1
)

set "ARGS="
:collect
if "%~1"=="" goto ask
set "ARGS=%ARGS% "%~1""
shift
goto collect

:ask
if not defined ARGS (
  set /p "TARGET=ลากไฟล์หรือโฟลเดอร์มาวาง แล้วกด Enter (หลาย path คั่นด้วย ; ): "
  if not defined TARGET exit /b 0
  set "TARGET=%TARGET:;=" "%"
  set "ARGS="%TARGET%""
)
set /p "DEL=ลบต้นฉบับหลังแปลงสำเร็จไหม? [y/N]: "
set "OPT="
if /i "%DEL%"=="y" set "OPT=--replace"

echo.
"%NODE_EXE%" "%SCRIPT_DIR%convert-to-mp4.mjs" %ARGS% --recursive %OPT%
echo.
pause
