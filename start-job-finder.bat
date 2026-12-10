@echo off
cd /d "%~dp0"
start "Local Job Finder" /min py -3 app.py
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8765
