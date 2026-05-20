@echo off
cd /d "%~dp0"

set "PORT=4000"
set "APP_URL=http://localhost:%PORT%"

title Amazon Video Creator - Starting...
echo.
echo   ================================================================
echo     Amazon Video Creator
echo   ================================================================
echo     TTS Voice    : en-US-EricNeural  (Priority 1)
echo     Fallback     : Brian / Emma / Roger / Andrew / Ryan
echo     TTS Timeout  : 25s per voice / 180s route
echo     AI Timeout   : 25s axios / 90s route / 60s client abort
echo     Image Quality: _SL1500_ forced on all Amazon images (max HQ)
echo     Image Sort   : HQ URL fetched before resolution detection
echo     Script Names : 1-2 word alias  e.g. 'Seagate Card' 'LG Monitor'
echo     Script Tone  : Conversion-focused -- warm, honest, drives purchase
echo   ================================================================
echo.


:: ── Check Node.js ──
echo   [1/3] Checking Node.js...
where node >nul 2>&1
if %ERRORLEVEL% neq 0 goto :no_node
echo          Node.js found - OK

:: ── Check if server is already running ──
echo   [2/3] Checking port %PORT%...
netstat -aon 2>nul | findstr "LISTENING" | findstr ":%PORT% " >nul 2>&1
if %ERRORLEVEL% equ 0 goto :already_running
echo          Port %PORT% is free - OK

:: ── Install deps if needed ──
echo   [3/3] Checking dependencies...
if not exist "node_modules" goto :install_deps
echo          Dependencies ready.
goto :start_server

:install_deps
echo          Installing dependencies (first run, please wait)...
call npm install
if %ERRORLEVEL% neq 0 goto :install_failed
echo          Dependencies installed.
goto :start_server

:: ── Launch Server ──
:start_server
echo.
echo   =============================================
echo     Starting server on %APP_URL%
echo     The browser will open automatically.
echo.
echo     Keep this window open while using the app.
echo     Close this window to stop the server.
echo   =============================================
echo.

title Amazon Video Creator - %APP_URL%
set NODE_OPTIONS=--max-old-space-size=8192
call npx tsx server.ts
echo.
echo   Server has stopped.
pause
goto :eof

:: ── Error handlers ──
:no_node
echo.
echo   ERROR: Node.js is not installed!
echo   Please install from https://nodejs.org
echo.
pause
goto :eof

:already_running
echo          Server already running. Opening browser...
start "" "%APP_URL%"
timeout /t 2 /nobreak >nul
goto :eof

:install_failed
echo.
echo   ERROR: npm install failed!
echo   Try running "npm install" from this folder manually.
echo.
pause
goto :eof
