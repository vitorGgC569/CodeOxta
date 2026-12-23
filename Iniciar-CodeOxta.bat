@echo off
setlocal EnableExtensions
title CodeOxta (OxtaInfer Local)
cd /d "%~dp0"

set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"
set "OXTAINFER_APP_ROOT=%APP_ROOT%"

echo ========================================================
echo   CodeOxta - OxtaInfer Local (Qwen4-35B-A3B padrao)
echo ========================================================

set "NODE_EXE=%APP_ROOT%\runtime\node.exe"
if not exist "%NODE_EXE%" (
  where node >nul 2>&1
  if errorlevel 1 (
    echo [ERRO] Node.js nao encontrado!
    echo Use o pacote portatil CodeOxta-Portable ou instale Node.js 22+.
    pause
    exit /b 1
  )
  set "NODE_EXE=node"
)
echo [OK] Runtime Node: %NODE_EXE%

set "OXTA_BIN=%APP_ROOT%\bin\oxtainfer-cli.exe"
if exist "%OXTA_BIN%" (
  echo [OK] Motor OxtaInfer: %OXTA_BIN%
) else (
  echo [ERRO] bin\oxtainfer-cli.exe nao encontrado!
  pause
  exit /b 1
)

if not exist "%LOCALAPPDATA%\OxtaInfer" mkdir "%LOCALAPPDATA%\OxtaInfer" >nul 2>&1
set "DAEMON_LOG=%LOCALAPPDATA%\OxtaInfer\daemon.log"

set "VERIFIER=%APP_ROOT%\packages\provider-oxtainfer\src\server\verify-engine.cjs"
"%NODE_EXE%" "%VERIFIER%" "%APP_ROOT%\bin" || exit /b 1
echo [1/2] Verificando OxtaInfer Daemon em http://127.0.0.1:8080 ...
powershell -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:8080/api/status' -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel% neq 0 (
  echo       Iniciando daemon (log: %DAEMON_LOG%)...
  start "OxtaInfer Daemon" /MIN cmd /c ""%OXTA_BIN%" daemon --host 127.0.0.1 --port 8080 >> "%DAEMON_LOG%" 2>&1"
  timeout /t 2 /nobreak >nul
)

"%NODE_EXE%" "%VERIFIER%" "%APP_ROOT%\bin" --ready || exit /b 1
echo [2/2] Iniciando CodeOxta em http://127.0.0.1:3773 ...
echo       Na 1a abertura, copie o pairingUrl ou Token exibido abaixo
echo       e cole no navegador (a sessao fica salva depois).
start "" cmd /c "timeout /t 4 /nobreak >nul && start http://127.0.0.1:3773"
"%NODE_EXE%" "%APP_ROOT%\apps\server\dist\bin.mjs" serve --host 127.0.0.1 --port 3773 --no-browser
pause
