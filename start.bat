@echo off
title ScryCast - IRL TTRPG Stream Overlay & Control
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ScryCast] Creating virtual environment...
    python -m venv .venv
    echo [ScryCast] Installing dependencies...
    ".venv\Scripts\pip.exe" install -r requirements.txt
)

echo [ScryCast] Starting server on http://0.0.0.0:8000 ...
".venv\Scripts\python.exe" main.py
pause
