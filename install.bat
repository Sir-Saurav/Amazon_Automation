@echo off
cd /d "%~dp0"
echo ========================================================
echo   Installing Amazon Video Creator (Laptop Edition)
echo ========================================================

echo Step 1/3: Installing Node.js dependencies...
call npm install

echo Step 2/3: Installing Python Edge TTS neural voice dependencies...
where python >nul 2>&1
if %ERRORLEVEL% equ 0 (
  python -m pip install --upgrade -r requirements.txt
) else (
  echo WARNING: Python not found on PATH. Please ensure Python is installed.
)

echo Step 3/3: Creating Desktop Shortcut...
cscript //nologo create_shortcut.vbs

echo ========================================================
echo   Installation complete! 
echo   You can now launch the app from the "Amazon Machine" shortcut on your desktop or run.bat.
echo ========================================================
pause
