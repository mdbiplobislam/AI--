@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is needed: https://nodejs.org & pause & exit /b 1)
set HOST=127.0.0.1
set PORT=3000
echo.
echo Website: http://localhost:3000
echo Panel:   http://localhost:3000/panel
echo Login:   see data\first-login.txt
echo Keep this window open. Close it to stop the system.
echo.
start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server.js
pause
