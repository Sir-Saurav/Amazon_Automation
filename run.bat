@echo off
cd /d "%~dp0"

set "PORT=4000"
set "APP_URL=http://localhost:4000"

title Amazon Machine - Starting...
echo.
echo   ================================================================
echo     Amazon Machine [Laptop Hardware Edition]
echo   ================================================================
echo     Video Engine : Ultra-Fast Zero-Seek GPU Hardware Renderer
echo     Deep Linking : Amazon Mobile App Intent + Smart Web Bridge
echo     GPU Encoder  : NVIDIA RTX 3050 NVENC [WebCodecs GPU Hardware]
echo     TTS Voice    : en-GB-RyanNeural [Priority 1 - Natural and Rich]
echo     Voice Pool   : Ryan / Liam / Andrew / Steffan / Ava / Emma
echo     AI Priority  : Gemini - Cerebras - Mistral - OpenRouter - Groq
echo     Max Memory   : 8 GB Heap Dedicated [16 GB Safe Batch Profile]
echo   ================================================================
echo.

:: ── Check Node.js ──
echo   [1/3] Checking Node.js...
where node >nul 2>&1
if %ERRORLEVEL% neq 0 (
  echo.
  echo   ERROR: Node.js is not installed!
  echo   Please install Node.js from https://nodejs.org
  echo.
  pause
  exit /b 1
)
echo          Node.js found - OK

:: ── Check Python and Edge TTS ──
echo   [2/3] Checking Python and Edge TTS...
where python >nul 2>&1
if %ERRORLEVEL% neq 0 (
  echo          WARNING: Python not found on PATH.
  goto :after_python_check
)

python -c "import edge_tts; import sys; sys.exit(0 if int(edge_tts.__version__.split('.')[0]) >= 7 else 1)" >nul 2>&1
if %ERRORLEVEL% neq 0 (
  echo          Updating or installing Python edge-tts package...
  python -m pip install --upgrade -r requirements.txt
) else (
  echo          Python and Edge TTS ready - OK
)

:after_python_check

:: ── Check Node dependencies ──
echo   [3/3] Checking dependencies...
if not exist "node_modules" (
  echo          Installing dependencies...
  call npm install
)
echo          Dependencies ready.

:: ── Check Port Availability ──
echo   Checking port %PORT%...
call npx kill-port %PORT% >nul 2>&1
echo          Port %PORT% ready.

:: ── Launch Server ──
echo.
echo   =============================================
echo     Starting server on %APP_URL%
echo     The browser will open automatically.
echo.
echo     Keep this window open while using the app.
echo     Close this window to stop the server.
echo   =============================================
echo.

:start_server
title Amazon Machine - %APP_URL%
set NODE_OPTIONS=--max-old-space-size=8192
call npx tsx server.ts

echo.
echo   =============================================
echo     Amazon Machine server has stopped.
echo   =============================================
echo.
echo   [R] Restart Server
echo   [Q] Quit / Close
echo.
set /p RESTART_CHOICE="Enter selection (Press Enter or R to Restart, Q to Quit): "
if /i "%RESTART_CHOICE%"=="Q" exit /b 0
call npx kill-port %PORT% >nul 2>&1
goto :start_server

