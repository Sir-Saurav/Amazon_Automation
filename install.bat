@echo off
echo =========================================
echo Installing Amazon Image Downloader App...
echo =========================================

echo Step 1/3: Installing dependencies...
call npm install

echo Step 2/3: Building the web application...
call npm run build

echo Step 3/3: Creating Desktop Shortcut...
cscript //nologo create_shortcut.vbs

echo =========================================
echo Installation complete! 
echo You can now launch the app from the "Amazon Video Creator" shortcut on your desktop.
echo =========================================
pause
