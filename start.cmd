@echo off
cd /d "%~dp0"
set PORT=18732
powershell.exe -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18732/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {} exit 1"
if not errorlevel 1 (
  start "" "http://127.0.0.1:18732/"
  exit /b
)
start "" "http://127.0.0.1:18732/"
node server.mjs
if errorlevel 1 pause
