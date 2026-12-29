@echo off
cd /d "%~dp0"
curl.exe -fsS http://localhost:3211/api/v1/store >nul 2>nul
if not errorlevel 1 (
 start "" "http://localhost:3211"
 exit /b
)
if not exist node_modules\express (
 call npm.cmd ci
 if errorlevel 1 pause
)
set OPEN_STORE=1
call npm.cmd start
pause


