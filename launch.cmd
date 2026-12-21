@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required. See README.txt.
  pause
  exit /b 1
)
powershell -NoProfile -Command "try { if ((Invoke-RestMethod 'http://127.0.0.1:60391/api/health' -TimeoutSec 2).ok) { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
  start "" "http://127.0.0.1:60391/"
  exit /b 0
)
start "" powershell -NoProfile -WindowStyle Hidden -Command "for($attempt = 0; $attempt -lt 15; $attempt++) { try { if ((Invoke-RestMethod 'http://127.0.0.1:60391/api/health' -TimeoutSec 1).ok) { Start-Process 'http://127.0.0.1:60391/'; exit } } catch {}; Start-Sleep -Milliseconds 350 }"
node market-server.mjs
pause
