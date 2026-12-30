param(
    [switch]$SkipZip,
    [switch]$IncludeCompact,
    [string]$OutputRoot,
    [string]$ServerBuild,
    [string]$DependencyRoot
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Gate = Join-Path $PSScriptRoot "public-media.cjs"
& node $Gate --source
if ($LASTEXITCODE) { throw "Public media source check failed" }
if (!$DependencyRoot) { $DependencyRoot = $RepoRoot }
$OutRoot = Join-Path $RepoRoot "dist-friend"
if ($OutputRoot) {
    if (Test-Path -LiteralPath $OutputRoot) { throw "Use a new output directory." }
    $OutRoot = [System.IO.Path]::GetFullPath($OutputRoot)
}
$Stage = Join-Path $OutRoot "CodeOxta-Portable"
$ZipPath = Join-Path $OutRoot "CodeOxta-Portable-Win64.zip"

$NodeSrc = (Get-Command node).Source
$OxtaBin = Join-Path $RepoRoot "bin\oxtainfer-cli.exe"
$ServerDist = Join-Path $RepoRoot "apps\server\dist"
if ($ServerBuild) { $ServerDist = (Resolve-Path -LiteralPath $ServerBuild).Path }
$Verifier = Join-Path $RepoRoot "packages\provider-oxtainfer\src\server\verify-engine.cjs"
& $NodeSrc $Verifier (Join-Path $RepoRoot "bin") --package
if ($LASTEXITCODE) { throw "Invalid engine distribution" }
$AcpScript = Join-Path $RepoRoot "packages\provider-oxtainfer\src\server\oxtainfer-acp-agent.mjs"

if (-not (Test-Path $OxtaBin)) { throw "Missing $OxtaBin. Copy compiled oxtainfer-cli.exe into bin\ first." }
if (-not (Test-Path (Join-Path $ServerDist "bin.mjs"))) { throw "Missing server dist. Run vp run --filter t3 build first." }
if (-not (Test-Path (Join-Path $ServerDist "client\index.html"))) { throw "Missing bundled web client in $ServerDist\client." }
if (-not (Test-Path $AcpScript)) { throw "Missing $AcpScript." }

Write-Host "Preparing portable package at $Stage ..." -ForegroundColor Cyan
if (Test-Path -LiteralPath $Stage) {
    $resolved = (Resolve-Path -LiteralPath $Stage).Path
    if ($resolved -ne (Join-Path $RepoRoot "dist-friend\CodeOxta-Portable") -or
        (Get-Item -LiteralPath $OutRoot).LinkType -or (Get-Item -LiteralPath $Stage).LinkType) {
        throw "Unsafe portable directory"
    }
    Move-Item -LiteralPath $resolved -Destination ($resolved + ".previous-" + [Guid]::NewGuid())
}
New-Item -ItemType Directory -Force -Path "$Stage\runtime", "$Stage\bin", "$Stage\apps\server\dist", "$Stage\packages\provider-oxtainfer\src\server", "$Stage\models" | Out-Null

# Optional private offline package. Never include local weights in public builds by default.
if ($IncludeCompact) {
    $compact = Join-Path $env:LOCALAPPDATA "OxtaInfer\models\oxta-compact"
    $destination = Join-Path $Stage "models\oxta-compact"
    New-Item -ItemType Directory -Path $destination | Out-Null
    $pins = @{
        "i1-folded.oxtapack" = "f4839d3afbe27059208cd7c59025a455e175fa01b975e4932400e06a64ac230e"
        "tokenizer.json" = "c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539"
    }
    foreach ($name in $pins.Keys) {
        Copy-Item -LiteralPath (Join-Path $compact $name) -Destination $destination
        if ((Get-FileHash -LiteralPath (Join-Path $destination $name)).Hash -ne $pins[$name]) {
            throw "Invalid OXTA Compact package"
        }
    }
}

Copy-Item -LiteralPath "$RepoRoot\LICENSE", "$RepoRoot\scripts\model-storage.cjs" -Destination $Stage

# 1. Embedded Node.js runtime (zero Node installation needed)
Copy-Item -Force $NodeSrc "$Stage\runtime\node.exe"

& "$PSScriptRoot\package-voice.ps1" -Stage $Stage
& "$PSScriptRoot\package-image.ps1" -Stage $Stage
Copy-Item -LiteralPath "$RepoRoot\docs\OXTA_IMAGE_LOCAL.md" -Destination "$Stage\image"
Copy-Item -LiteralPath "$RepoRoot\THIRD_PARTY_OXTA.md" -Destination $Stage
Copy-Item -LiteralPath "$RepoRoot\desktop-oxta\voice-model-license.txt" -Destination "$Stage\voice"
# 2. Verified runtime and signed manifest
Copy-Item -LiteralPath $OxtaBin, "$RepoRoot\bin\oxtainfer.json", "$RepoRoot\bin\oxtainfer.sig" -Destination "$Stage\bin"
& $NodeSrc $Verifier "$Stage\bin" --package
if ($LASTEXITCODE) { throw "Invalid staged engine" }

# 3. Built CodeOxta server + web client (excluding *.map to keep zip small)
robocopy $ServerDist "$Stage\apps\server\dist" /E /XF *.map /NFL /NDL /NJH /NJS /NC /NS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy server dist failed ($LASTEXITCODE)" }

# 4. Self-contained ACP bridge script
Copy-Item -Force $Verifier "$Stage\packages\provider-oxtainfer\src\server\verify-engine.cjs"
Copy-Item -Force $AcpScript "$Stage\packages\provider-oxtainfer\src\server\oxtainfer-acp-agent.mjs"
Copy-Item -Force (Join-Path (Split-Path $AcpScript) "oxta-image.mjs") "$Stage\packages\provider-oxtainfer\src\server\oxta-image.mjs"

Copy-Item -LiteralPath (Join-Path (Split-Path $AcpScript) "image-sources.mjs") -Destination "$Stage\packages\provider-oxtainfer\src\server"
# 4b. Minimal Windows x64 native runtime externals required by apps/server/dist/bin.mjs
$StageNodeModules = "$Stage\node_modules"
New-Item -ItemType Directory -Force -Path $StageNodeModules | Out-Null

function Copy-PnpmPackage {
    param([string]$PkgName)
    $candidates = @(
        (Join-Path $DependencyRoot "apps\server\node_modules\$PkgName"),
        (Join-Path $DependencyRoot "node_modules\$PkgName")
    )
    $src = $null
    foreach ($c in $candidates) {
        if (Test-Path $c) {
            $item = Get-Item $c
            $src = if ($item.LinkType) { $item.Target | Select-Object -First 1 } else { $item.FullName }
            if (-not [System.IO.Path]::IsPathRooted($src)) {
                $src = [System.IO.Path]::GetFullPath((Join-Path $item.Directory.FullName $src))
            }
            break
        }
    }
    if (-not $src) {
        # Fallback: scan node_modules/.pnpm
        $escaped = ($PkgName -replace '/', '+')
        $match = Get-ChildItem -Directory (Join-Path $DependencyRoot "node_modules\.pnpm") -Filter "$escaped@*" | Select-Object -First 1
        if ($match) {
            $src = Join-Path $match.FullName "node_modules\$PkgName"
        }
    }
    if (-not $src -or -not (Test-Path $src)) {
        Write-Warning "Optional runtime package not found: $PkgName"
        return
    }
    $dst = Join-Path $StageNodeModules $PkgName
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
    robocopy $src $dst /E /XD node_modules /XF *.pdb /NFL /NDL /NJH /NJS /NC /NS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $PkgName ($LASTEXITCODE)" }
    Write-Host "  + bundled runtime dep: $PkgName" -ForegroundColor DarkGray
}

foreach ($dep in @(
    "@ff-labs/fff-node",
    "@ff-labs/fff-bin-win32-x64",
    "ffi-rs",
    "@yuuang/ffi-rs-win32-x64-msvc",
    "koffi",
    "@koromix/koffi-win32-x64",
    "node-pty",
    "node-addon-api",
    "undici"
)) {
    Copy-PnpmPackage $dep
}

# 5. Launchers (pure ASCII for safe cmd.exe execution on any Windows locale)
$IniciarBat = @'
@echo off
setlocal EnableExtensions
title CodeOxta (OxtaInfer Local)
cd /d "%~dp0"

set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"
set "OXTAINFER_APP_ROOT=%APP_ROOT%"

echo ========================================================
echo   CodeOxta - OxtaInfer Local (OXTA Native padrao)
echo ========================================================

set "NODE_EXE=%APP_ROOT%\runtime\node.exe"
if not exist "%NODE_EXE%" (
  echo [ERRO] runtime\node.exe nao encontrado!
  pause
  exit /b 1
)

set "OXTA_BIN=%APP_ROOT%\bin\oxtainfer-cli.exe"
if not exist "%OXTA_BIN%" (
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
  "%NODE_EXE%" "%APP_ROOT%\model-storage.cjs"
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
'@

$ChatLeveBat = @'
@echo off
setlocal EnableExtensions
title OxtaInfer - Modo Chat Leve GTX 970 (OXTA Classic)
cd /d "%~dp0"

set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"
set "SHARD1=oxta-classic-00001-of-00002.gguf"

set "GGUF=%~1"
if "%GGUF%"=="" if exist "%APP_ROOT%\models\oxta-classic\%SHARD1%" set "GGUF=%APP_ROOT%\models\oxta-classic\%SHARD1%"
if "%GGUF%"=="" if exist "%APP_ROOT%\models\%SHARD1%" set "GGUF=%APP_ROOT%\models\%SHARD1%"
if "%GGUF%"=="" if exist "%LOCALAPPDATA%\OxtaInfer\models\oxta-classic\%SHARD1%" set "GGUF=%LOCALAPPDATA%\OxtaInfer\models\oxta-classic\%SHARD1%"
if "%GGUF%"=="" if exist "%LOCALAPPDATA%\OxtaInfer\models\%SHARD1%" set "GGUF=%LOCALAPPDATA%\OxtaInfer\models\%SHARD1%"

if "%GGUF%"=="" (
  echo [AVISO] Shards do OXTA Classic nao encontrados!
  echo Execute primeiro Baixar-OXTA-Classic.bat ou coloque os 2 arquivos .gguf em:
  echo   %APP_ROOT%\models\oxta-classic\
  echo   ou %LOCALAPPDATA%\OxtaInfer\models\oxta-classic\
  echo.
  echo Tambem e possivel arrastar o shard 00001 sobre este .bat.
  pause
  exit /b 1
)

echo Iniciando chat local...
"%APP_ROOT%\runtime\node.exe" "%APP_ROOT%\packages\provider-oxtainfer\src\server\verify-engine.cjs" "%APP_ROOT%\bin" || exit /b 1
echo Abra http://127.0.0.1:8080 quando o modelo estiver pronto.
"%APP_ROOT%\bin\oxtainfer-cli.exe" chat --gguf "%GGUF%"

pause
'@

$DoctorBat = @'
@echo off
setlocal
title OxtaInfer - Diagnostico de Hardware
cd /d "%~dp0"
"%~dp0runtime\node.exe" "%~dp0packages\provider-oxtainfer\src\server\verify-engine.cjs" "%~dp0bin" || exit /b 1
"%~dp0bin\oxtainfer-cli.exe" doctor
echo.
pause
'@

$DownloadBat = @'
@echo off
setlocal EnableExtensions
title OxtaInfer - Baixar OXTA Classic
cd /d "%~dp0"

set "DEST=%LOCALAPPDATA%\OxtaInfer\models\oxta-classic"
if not exist "%DEST%" mkdir "%DEST%"

set "S1=oxta-classic-00001-of-00002.gguf"
set "S2=oxta-classic-00002-of-00002.gguf"
set "U1=https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ3_XXS/Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf"
set "U2=https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ3_XXS/Qwen4-35B-A3B-UD-IQ3_XXS-00002-of-00002.gguf"

echo ================================================================
echo   Download retomavel - OXTA Classic (~26,76 GiB)
echo   Destino: %DEST%
echo   Voce pode fechar e reabrir a qualquer momento para continuar.
echo ================================================================
echo.

if not exist "%DEST%\%S1%" (
  echo [1/2] Baixando shard 00001 (~16,03 GiB)...
  curl.exe -L -C - --fail --retry 4 --retry-delay 2 --connect-timeout 20 -o "%DEST%\%S1%.part" "%U1%"
  if errorlevel 1 (
    echo [ERRO] Falha no download do shard 00001. Execute novamente para retomar.
    pause
    exit /b 1
  )
  move /y "%DEST%\%S1%.part" "%DEST%\%S1%" >nul
) else (
  echo [1/2] Shard 00001 ja existe. Pulando.
)

if not exist "%DEST%\%S2%" (
  echo [2/2] Baixando shard 00002 (~10,73 GiB)...
  curl.exe -L -C - --fail --retry 4 --retry-delay 2 --connect-timeout 20 -o "%DEST%\%S2%.part" "%U2%"
  if errorlevel 1 (
    echo [ERRO] Falha no download do shard 00002. Execute novamente para retomar.
    pause
    exit /b 1
  )
  move /y "%DEST%\%S2%.part" "%DEST%\%S2%" >nul
) else (
  echo [2/2] Shard 00002 ja existe. Pulando.
)

echo.
echo [OK] Validando arquivos GGUF...
powershell -NoProfile -Command "foreach ($f in @('%DEST%\%S1%','%DEST%\%S2%')) { $b = [System.IO.File]::OpenRead($f); $m = New-Object byte[] 4; [void]$b.Read($m,0,4); $b.Close(); $sig = [System.Text.Encoding]::ASCII.GetString($m); if ($sig -ne 'GGUF') { Write-Host '[ERRO] Magic invalido em' $f; exit 1 }; Write-Host '[OK]' $f '-> GGUF (' ([math]::Round((Get-Item $f).Length/1GB,2)) 'GiB)' }"
if errorlevel 1 (
  pause
  exit /b 1
)

echo.
echo Pronto! Agora clique duas vezes em Iniciar-CodeOxta.bat ou Modo-Chat-Leve-GTX970.bat.
pause
'@

$Readme = @'
========================================================================
  CodeOxta + OxtaInfer Portable (Windows 64-bit)
  Verifique a compatibilidade com o diagnostico local.
  Zero instalacao de Python, PyTorch, Node.js, Git ou Rust!
========================================================================

1. REQUISITOS
-------------
- Driver NVIDIA R580+ (com suporte Vulkan 1.3) para GTX 970.
  (Em GPUs AMD RX 6000/7000+, use Adrenalin atualizado.)
- 32 GiB DDR5 recomendados para o modelo OXTA Classic.
- Dica importante: feche jogos, abas pesadas do navegador e outros
  servidores LLM (Ollama / llama-server) para manter a VRAM e o page
  cache do Windows livres.

2. PRIMEIRO PASSO (1 CLIQUE)
----------------------------
Execute:
  Diagnostico-Hardware.bat

O diagnostico mostra a GPU, a memoria disponivel e os modelos instalados.

3. BAIXAR O MODELO PRINCIPAL (OPCIONAL ANTES DE ABRIR)
------------------------------------------------------
Voce tem duas opcoes:
  A) Clicar em Baixar-OXTA-Classic.bat (retomavel, ~26,76 GiB em 2 shards).
  B) Abrir direto Iniciar-CodeOxta.bat e mandar uma mensagem (o daemon
     baixa automaticamente com progresso em % e MB/s).

Os modelos ficam salvos em:
  %LOCALAPPDATA%\OxtaInfer\models\
(Tambem sao detectados automaticamente se voce colocar dentro de models\
nesta propria pasta.)

4. COMO USAR
------------
- IDE / Agente completo de programacao (recomendado):
    Iniciar-CodeOxta.bat  -> abre http://127.0.0.1:3773
  Na 1a abertura, o terminal exibe um pairingUrl / Token de uso unico.
  Abra o link (ou cole o Token) no navegador; a sessao fica salva depois.
  Ferramentas locais integradas: read_file, write_file, edit_file,
  list_files, grep e run_command (escopadas ao projeto aberto).

- Interface web leve direta (API OpenAI na :8080, menor uso de RAM):
    Modo-Chat-Leve-GTX970.bat -> abre http://127.0.0.1:8080

5. MODELOS DISPONIVEIS NO SELETOR UNICO OXTA
--------------------------------------------
- OXTA Image 2.1 Small e Medium para pesquisa nao comercial. Veja image/OXTA_IMAGE_LOCAL.md.
- Escolha uma variante OXTA no aplicativo. O modo padrao e OXTA Native.

6. THINKING MODE (RACIOCINIO)
-----------------------------
No CodeOxta, use o seletor Thinking:
- Off   : resposta direta e mais rapida (otimo para edicao de codigo)
- Low   : raciocinio curto antes da resposta
- High / XHigh : raciocinio mais profundo para problemas complexos

7. LOGS E SUPORTE
-----------------
- Log do daemon: %LOCALAPPDATA%\OxtaInfer\daemon.log
- Se faltar memoria, feche outros aplicativos ou escolha um modelo menor.
'@

$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText("$Stage\Iniciar-CodeOxta.bat", ($IniciarBat -replace "`r?`n", "`r`n"), $enc)
[System.IO.File]::WriteAllText("$Stage\Modo-Chat-Leve-GTX970.bat", ($ChatLeveBat -replace "`r?`n", "`r`n"), $enc)
[System.IO.File]::WriteAllText("$Stage\Diagnostico-Hardware.bat", ($DoctorBat -replace "`r?`n", "`r`n"), $enc)
[System.IO.File]::WriteAllText("$Stage\Baixar-OXTA-Classic.bat", ($DownloadBat -replace "`r?`n", "`r`n"), $enc)
[System.IO.File]::WriteAllText("$Stage\LEIA-ME.txt", ($Readme -replace "`r?`n", "`r`n"), $enc)

& node $Gate --seal $Stage
if ($LASTEXITCODE) { throw "Invalid Public payload" }
Write-Host "[OK] Staged $Stage" -ForegroundColor Green

if (-not $SkipZip) {
    if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
    Write-Host "Compressing to $ZipPath ..." -ForegroundColor Cyan
    Push-Location $OutRoot
    try {
        & tar.exe -a -c -f "CodeOxta-Portable-Win64.zip" "CodeOxta-Portable"
        if ($LASTEXITCODE -ne 0) { throw "tar zip failed ($LASTEXITCODE)" }
    } finally {
        Pop-Location
    }
    try {
        & "$PSScriptRoot/verify-public-zip.ps1" -Archive $ZipPath -Stage $Stage
    } catch {
        Rename-Item -LiteralPath $ZipPath -NewName ("REJECTED-" + [Guid]::NewGuid() + ".invalid")
        throw
    }
    $szMB = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
    $hash = (Get-FileHash $ZipPath -Algorithm SHA256).Hash
    Set-Content -Encoding ASCII -LiteralPath "$ZipPath.sha256" -Value "$hash  CodeOxta-Portable-Win64.zip"
    Write-Host "[OK] Created $ZipPath ($szMB MB, SHA256=$hash)" -ForegroundColor Green
}
