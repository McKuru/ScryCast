@echo off
title ScryCast - IRL TTRPG Stream Overlay & Control
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ScryCast] Creating virtual environment...
    python -m venv .venv
)

".venv\Scripts\python.exe" -c "import fastapi, uvicorn, obsws_python" >nul 2>&1
if errorlevel 1 (
    echo [ScryCast] Installing dependencies from requirements.txt...
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
)

echo [ScryCast] Starting server on http://0.0.0.0:8000 ...
".venv\Scripts\python.exe" main.py
pause
