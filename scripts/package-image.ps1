param([Parameter(Mandatory=$true)][string]$Stage)
$ErrorActionPreference = "Stop"
$dst = Join-Path $Stage "image"
$src = Join-Path (Split-Path -Parent $PSScriptRoot) "packages/provider-oxtainfer/src/server"
$worker = $env:CODEOXTA_IMAGE_EXE
if (!$worker) { $worker = Join-Path $PSScriptRoot "../packaging/image/oxta-image.exe" }
$expected = "65bd0204c7635a6a6cfafd542219bea228b466b0130be514a3c91719510d3baa"
if ((Get-FileHash -LiteralPath $worker).Hash -ne $expected -or
    !(Select-String -LiteralPath "$src/oxta-image.mjs" -SimpleMatch $expected -Quiet)) {
    throw "Unverified OXTA Image worker"
}
$usage = (& $worker image --help 2>&1) -join "`n"
if ($LASTEXITCODE -ne 0 -or ($usage -match '--edit-stdin|--image-stdin') -or !($usage -match 'large' -and $usage -match 'native')) {
    throw "Release requires the text-only image worker with small, medium, large and native"
}
New-Item -ItemType Directory -Path "$dst/bin","$dst/runtime" | Out-Null
Copy-Item -LiteralPath $worker -Destination "$dst/bin/oxta-image.exe"
if ((Get-FileHash "$dst/bin/oxta-image.exe").Hash -ne $expected) { throw "Image worker copy failed" }
$zip = $env:CODEOXTA_IMAGE_RUNTIME_ZIP
if (!$zip) {
    $zip = Join-Path $env:TEMP ("codeoxta-vk-" + [guid]::NewGuid() + ".zip")
    & curl.exe --proto '=https' --proto-redir '=https' -fsSL --retry 2 "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1352-400a530/sd-master-400a530-bin-win-vulkan-x64.zip" -o $zip
    if ($LASTEXITCODE) { throw "Cannot fetch Vulkan runtime" }
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne "8deed846e8ca3d3aff009f64bbde37b23719b9484e8fd091382640bfecce694a") {
    throw "Invalid OXTA Image runtime"
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    foreach ($item in $archive.Entries) {
        if ($item.FullName -cmatch '^[a-zA-Z0-9._-]+\.(dll|txt)$') {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($item, (Join-Path "$dst/runtime" $item.Name))
        }
    }
} finally { $archive.Dispose() }
if (!(Test-Path "$dst/runtime/stable-diffusion.dll") -or !(Test-Path "$dst/runtime/stable-diffusion.cpp.txt")) { throw "Incomplete image runtime" }
if (!$env:CODEOXTA_IMAGE_RUNTIME_ZIP) { Remove-Item -LiteralPath $zip }
foreach ($lib in "msvcp140.dll","vcruntime140.dll","vcruntime140_1.dll","vcomp140.dll") {
    Copy-Item -LiteralPath (Join-Path "$Stage/voice" $lib) -Destination "$dst/bin"
}
& node --input-type=module -e "import {writeFileSync} from 'node:fs'; import {join} from 'node:path'; import {pathToFileURL} from 'node:url'; const {assets,notice}=await import(pathToFileURL(process.argv[1]));const file='LICENSE-OXTA-Image.txt';const {acquire}=await import(pathToFileURL(process.argv[2]));await acquire(join(process.argv[3],file),assets[file],new AbortController().signal,()=>{});writeFileSync(join(process.argv[3],'Notice.txt'),notice);" "$src/image-sources.mjs" "$src/oxta-image.mjs" "$dst"
if ($LASTEXITCODE) { throw "Image license or notice unavailable" }
