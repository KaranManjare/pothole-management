@echo off
title Roadkind Development

set "ROOT=%~dp0"

echo =====================================
echo       ROADKIND DEVELOPMENT
echo =====================================

if not exist "%ROOT%.venv\Scripts\python.exe" (
    echo Python virtual environment not found!
    pause
    exit /b 1
)

if not exist "%ROOT%frontend\node_modules" (
    echo Installing frontend dependencies...
    cd /d "%ROOT%frontend"
    call npm ci
)

echo Starting FastAPI backend...

start "Roadkind Backend" cmd /k "cd /d "%ROOT%backend" && "%ROOT%.venv\Scripts\python.exe" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

timeout /t 3 /nobreak >nul

echo Starting React frontend...

start "Roadkind Frontend" cmd /k "cd /d "%ROOT%frontend" && npm run dev"

timeout /t 3 /nobreak >nul

start http://localhost:5173

echo.
echo Roadkind services launched!
pause