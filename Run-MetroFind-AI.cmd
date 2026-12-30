@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
 echo Install Python dependencies using the README first.
 pause
 exit /b 1
)
set METRO_ENGINE=clip
".venv\Scripts\python.exe" server.py
pause
