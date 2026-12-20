@echo off
title Roadkind Launcher

echo Starting Roadkind Backend...
start "Roadkind Backend" cmd /k "cd /d D:\Projects\pothole-management\backend && ..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

timeout /t 3 /nobreak >nul

echo Starting Roadkind Frontend...
start "Roadkind Frontend" cmd /k "cd /d D:\Projects\pothole-management\frontend && npm run dev"

echo.
echo Roadkind is starting!
echo Frontend: https://localhost:5173
echo Backend: http://127.0.0.1:8000
pause