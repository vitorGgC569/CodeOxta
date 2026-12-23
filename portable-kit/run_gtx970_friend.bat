@echo off
setlocal
title OxtaInfer · Qwen4-35B-A3B (GTX 970 4 GiB + i7-13700KF)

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

rem Modo seguro para GTX 970 (mantem VRAM ~2,66 GiB, abaixo do degrau de 3,5 GiB Maxwell)
set "OXTAINFER_GPU_MOE_LAYERS=0"

echo Iniciando OxtaInfer Qwen4-35B-A3B (modo GTX 970 GPU_MOE=0, threads=8)...
echo Abra no navegador: http://127.0.0.1:8080
start "" http://127.0.0.1:8080

"%DIR%oxtainfer-cli.exe" qwen4-serve ^
  --gguf "%GGUF%" ^
  --host 127.0.0.1 ^
  --port 8080 ^
  --max-ctx 4096 ^
  --threads 8 ^
  --speculative auto ^
  --draft-k 1

pause
