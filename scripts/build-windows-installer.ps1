param(
    [switch]$SkipPortableRefresh,
    [string]$OutputRoot,
    [string]$PortableBuild,
    [string]$DependencyRoot
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Gate = Join-Path $PSScriptRoot "public-media.cjs"
& node $Gate --source
if ($LASTEXITCODE) { throw "Public media source check failed" }
$PortableScript = Join-Path $RepoRoot "scripts\package-friend-portable.ps1"
$PortableDir = Join-Path $RepoRoot "dist-friend\CodeOxta-Portable"
$DesktopDir = Join-Path $RepoRoot "desktop-oxta"
$AppVersion = (Get-Content (Join-Path $DesktopDir "package.json") -Raw | ConvertFrom-Json).version
$StageDir = Join-Path $DesktopDir "stage"
$OutDir = Join-Path $RepoRoot "dist-installer"
$IconPath = Join-Path $RepoRoot "desktop-oxta\assets\mochi-icon.ico"
if (!$DependencyRoot) { $DependencyRoot = $RepoRoot }
$BuilderBin = Join-Path $DependencyRoot "apps\desktop\node_modules\.bin\electron-builder.cmd"

if ($PortableBuild) {
    if (-not $SkipPortableRefresh) { throw "Use -SkipPortableRefresh with -PortableBuild" }
    $PortableDir = (Resolve-Path -LiteralPath $PortableBuild).Path
}
if ($OutputRoot) {
    $OutDir = [System.IO.Path]::GetFullPath($OutputRoot)
    if (Test-Path -LiteralPath $OutDir) { throw "Use a new output directory" }
}
$StageDir = Join-Path $DesktopDir ("stage-" + [Guid]::NewGuid())
$env:CODEOXTA_PORTABLE_DIR = $PortableDir
if (-not $SkipPortableRefresh) {
    Write-Host "[1/3] Refreshing CodeOxta-Portable payload..." -ForegroundColor Cyan
    & powershell -NoProfile -ExecutionPolicy Bypass -File $PortableScript -SkipZip
    if ($LASTEXITCODE -ne 0) { throw "package-friend-portable.ps1 failed ($LASTEXITCODE)" }
}

if (-not (Test-Path (Join-Path $PortableDir "bin\oxtainfer-cli.exe"))) {
    throw "Missing payload at $PortableDir"
}
$Verifier = Join-Path $RepoRoot "packages\provider-oxtainfer\src\server\verify-engine.cjs"
& node $Verifier "$RepoRoot\bin" --package
if ($LASTEXITCODE) { throw "Invalid engine package" }
& node $Verifier "$PortableDir\bin" --package
if ($LASTEXITCODE) { throw "Invalid staged engine package" }
if ((Get-FileHash "$RepoRoot\bin\oxtainfer.json").Hash -ne (Get-FileHash "$PortableDir\bin\oxtainfer.json").Hash -or
    (Get-FileHash $Verifier).Hash -ne (Get-FileHash "$PortableDir\packages\provider-oxtainfer\src\server\verify-engine.cjs").Hash) {
    throw "Stale portable build"
}
& node $Gate --payload $PortableDir
if ($LASTEXITCODE) { throw "Unverified portable build" }
$PublicSeal = (Get-FileHash -LiteralPath "$PortableDir/PUBLIC-SHA256.json").Hash
$env:CODEOXTA_PUBLIC_GATE = $Gate
$env:CODEOXTA_PUBLIC_SEAL = $PublicSeal
if (-not (Test-Path $BuilderBin)) {
    throw "Missing electron-builder at $BuilderBin"
}

Write-Host "[2/3] Staging desktop-oxta Electron shell..." -ForegroundColor Cyan
if (Test-Path -LiteralPath $OutDir) {
    $OutDir = Join-Path $RepoRoot ("dist-installer\" + $AppVersion + "-" + [Guid]::NewGuid())
}
New-Item -ItemType Directory -Force -Path $StageDir, $OutDir | Out-Null

Copy-Item -Force (Join-Path $DesktopDir "package.json") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "main.cjs") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "engine-updates.cjs") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "voice.cjs") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "voice-preload.cjs") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "splash.html") $StageDir
Copy-Item -Force (Join-Path $DesktopDir "afterPack.cjs") $StageDir
# Only the three approved desktop assets belong in the public shell.
New-Item -ItemType Directory -Path "$StageDir/assets" | Out-Null
foreach ($asset in "mochi-icon.ico","mochi-icon.png","mochi_inferindo.gif") {
    Copy-Item -LiteralPath "$DesktopDir/assets/$asset" -Destination "$StageDir/assets"
}

$BuilderConfig = @{
    appId = "com.oxta.codeoxta"
    productName = "CodeOxta"
    electronVersion = "44.13.3"
    afterPack = (Join-Path $StageDir "afterPack.cjs")
    directories = @{
        output = $OutDir
    }
    files = @("package.json", "main.cjs", "engine-updates.cjs", "voice.cjs", "voice-preload.cjs", "splash.html", "assets/**/*")
    extraResources = @(
        @{
            from = $PortableDir
            to = "payload"
            filter = @("**/*")
        }
    )
    win = @{
        target = @(
            @{
                target = "nsis"
                arch = @("x64")
            }
        )
        icon = $IconPath
        artifactName = "CodeOxta-Setup-`${version}-`${arch}.`${ext}"
        executableName = "CodeOxta"
        signAndEditExecutable = $true
    }
    nsis = @{
        oneClick = $false
        allowToChangeInstallationDirectory = $true
        perMachine = $false
        createDesktopShortcut = $true
        createStartMenuShortcut = $true
        shortcutName = "CodeOxta"
        uninstallDisplayName = "CodeOxta (OxtaInfer Local)"
        runAfterFinish = $true
        installerLanguages = @("pt_BR", "en_US")
        language = "1046"
    }
    publish = @(
        @{
            provider = "github"
            owner = "vitorGgC569"
            repo = "CodeOxta"
        }
    )
}

$ConfigPath = Join-Path $StageDir "electron-builder.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($ConfigPath, ($BuilderConfig | ConvertTo-Json -Depth 10), $Utf8NoBom)

Write-Host "[3/3] Building CodeOxta.exe and CodeOxta-Setup-$AppVersion-x64.exe (NSIS)..." -ForegroundColor Cyan
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
Push-Location $StageDir
try {
    & $BuilderBin --win nsis --x64 --config $ConfigPath --publish never
    if ($LASTEXITCODE -ne 0) { throw "electron-builder failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$SetupExe = Join-Path $OutDir "CodeOxta-Setup-$AppVersion-x64.exe"
$UnpackedExe = Join-Path $OutDir "win-unpacked\CodeOxta.exe"

if (-not (Test-Path $SetupExe)) { throw "Expected installer not found at $SetupExe" }
if (-not (Test-Path $UnpackedExe)) { throw "Expected executable not found at $UnpackedExe" }

& node $Gate --payload "$OutDir/win-unpacked/resources/payload"
if ($LASTEXITCODE -or (Get-FileHash -LiteralPath "$OutDir/win-unpacked/resources/payload/PUBLIC-SHA256.json").Hash -ne $PublicSeal) {
    throw "Installer and portable Public inventories differ"
}
$InstalledBin = Join-Path $OutDir "win-unpacked\resources\payload\bin"
& node $Verifier $InstalledBin --package
if ($LASTEXITCODE -or (Get-FileHash "$RepoRoot\bin\oxtainfer.json").Hash -ne (Get-FileHash "$InstalledBin\oxtainfer.json").Hash) {
    throw "Installer engine differs from verified package"
}

foreach ($f in @($SetupExe, $UnpackedExe)) {
    $szMB = [math]::Round((Get-Item $f).Length / 1MB, 2)
    $hash = (Get-FileHash $f -Algorithm SHA256).Hash
    if ($f -eq $SetupExe) { Set-Content -Encoding ASCII -LiteralPath "$f.sha256" -Value "$hash  $(Split-Path -Leaf $f)" }
    Write-Host "[OK] $f ($szMB MB, SHA256=$hash)" -ForegroundColor Green
}
