@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required. See README.txt.
  pause
  exit /b 1
)
set "DESK_OPEN=foreach($base in @('http://127.0.0.1:60391/','http://localhost:60391/')) { try { $health=Invoke-RestMethod ($base+'api/health') -TimeoutSec 1; if ($health.ok) { Start-Process $base; exit 0 } } catch {} }"
powershell -NoProfile -Command "%DESK_OPEN%; exit 1"
if not errorlevel 1 exit /b 0
start "" powershell -NoProfile -WindowStyle Hidden -Command "for($attempt = 0; $attempt -lt 15; $attempt++) { %DESK_OPEN%; Start-Sleep -Milliseconds 350 }"
node market-server.mjs
pause
