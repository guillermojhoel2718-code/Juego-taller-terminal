@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ============================================================
echo PLAZA ESCAPADA VIRTUAL - CENTRO COMUNITARIO SAN LUIS (PORTABLE OFFLINE)
echo ============================================================
if exist "%~dp0node
ode.exe" (
  "%~dp0node
ode.exe" "%~dp0serve.mjs"
  if errorlevel 1 pause
  exit /b
)
where node >nul 2>&1
if not errorlevel 1 (
  node "%~dp0serve.mjs"
  if errorlevel 1 pause
  exit /b
)
where py >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  py -m http.server 5173 --bind 127.0.0.1 --directory "%~dp0app"
  if errorlevel 1 pause
  exit /b
)
where python >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  python -m http.server 5173 --bind 127.0.0.1 --directory "%~dp0app"
  if errorlevel 1 pause
  exit /b
)
echo No se encontro Node.js portable, Node.js, Python ni el iniciador py.
echo Instala Node.js o Python, o vuelve a generar el paquete con --with-node.
pause
