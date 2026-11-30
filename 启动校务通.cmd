@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Please install Python 3.10 or newer and enable Add Python to PATH.
  pause
  exit /b 1
)
python -c "import json,urllib.request as u; assert 'card' in json.load(u.urlopen('http://127.0.0.1:8765/api/catalog',timeout=1))['sources']" >nul 2>nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:8765/"
  exit /b
)
set "CAMPUS_PY=python"
if exist ".venv\Scripts\python.exe" set "CAMPUS_PY=.venv\Scripts\python.exe"
"%CAMPUS_PY%" -c "import numpy" >nul 2>nul
if errorlevel 1 (
  python -m venv .venv
  if errorlevel 1 goto failed
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
  set "CAMPUS_PY=.venv\Scripts\python.exe"
)
"%CAMPUS_PY%" -B app.py --open
if errorlevel 1 goto failed
exit /b
:failed
echo Campus Copilot could not start. See the error above.
pause
exit /b 1
