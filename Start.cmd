@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
    py -3 -B app.py
    if not errorlevel 1 exit /b 0
    pause
    exit /b 1
)
where python >nul 2>&1
if not errorlevel 1 (
    python -B app.py
    if not errorlevel 1 exit /b 0
    pause
    exit /b 1
)
echo Python 3.11 or newer is required.
pause
exit /b 1
