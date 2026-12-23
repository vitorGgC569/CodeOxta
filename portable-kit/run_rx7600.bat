@echo off
setlocal
title OxtaInfer - Chat local
set "DIR=%~dp0"
set "GGUF=%~1"
if "%GGUF%"=="" set "GGUF=%DIR%Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf"

if not exist "%GGUF%" (
  echo [ERRO] Arquivo GGUF nao encontrado:
  echo   "%GGUF%"
  echo.
  echo Coloque os dois shards nesta pasta ou arraste o shard 00001 sobre este .bat:
  echo   Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf
  echo   Qwen4-35B-A3B-UD-IQ3_XXS-00002-of-00002.gguf
  pause
  exit /b 1
)

node "%DIR%..\packages\provider-oxtainfer\src\server\verify-engine.cjs" "%DIR%..\bin" || exit /b 1
echo Abra http://127.0.0.1:8080 quando o modelo estiver pronto.
"%DIR%..\bin\oxtainfer-cli.exe" chat --gguf "%GGUF%"
pause
