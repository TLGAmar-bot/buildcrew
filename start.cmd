@echo off
setlocal
rem BuildCrew launcher - uses the portable Node install in E:\ai\.tools
set "NODE_HOME=E:\ai\.tools\node-v26.15.0-win-x64"
if not exist "%NODE_HOME%\node.exe" (
  echo Node was not found at %NODE_HOME%.
  echo Edit this file and set NODE_HOME to your Node install folder.
  pause
  exit /b 1
)
set "PATH=%NODE_HOME%;%PATH%"
set "npm_config_cache=E:\ai\.tools\npm-cache"
set "TEMP=E:\ai\.tools\tmp"
set "TMP=E:\ai\.tools\tmp"
cd /d "%~dp0"
echo Starting BuildCrew at http://localhost:5173 ...
call npm.cmd run dev -- --port 5173 --open
echo.
echo BuildCrew server stopped.
pause
