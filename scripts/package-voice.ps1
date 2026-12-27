param([Parameter(Mandatory=$true)][string]$Stage)
$ErrorActionPreference="Stop"
$dir = Join-Path $Stage "voice"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$work = Join-Path $env:TEMP ("codeoxta-voice-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
function Get-VoiceAsset([string]$Url,[string]$File,[string]$Hash) {
    & curl.exe --proto '=https' --proto-redir '=https' -fsSL --retry 3 $Url -o $File
    if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $File).Hash -ne $Hash) {throw "Invalid voice asset"}
}
try {
    Get-VoiceAsset "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip" "$work/stt.zip" "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b"
    Get-VoiceAsset "https://raw.githubusercontent.com/ggml-org/whisper.cpp/b5907/LICENSE" "$dir/LICENSE.txt" "94F29BBED6A22C35B992C5C6EBF0E7C92F13B836B90F36F461C9CF2F0F1D010D"
    Expand-Archive -LiteralPath "$work/stt.zip" -DestinationPath $work
    Copy-Item -Path "$work/Release/whisper-cli.exe","$work/Release/whisper.dll","$work/Release/ggml*.dll" -Destination $dir
    $crt = Get-ChildItem 'C:\Program Files*\Microsoft Visual Studio\*\*\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT' -Directory | Sort-Object FullName -Descending | Select-Object -First 1
    if (!$crt) {throw "Install VS C++ x64 redistributable files on the build machine"}
    foreach ($lib in "msvcp140.dll","vcruntime140.dll","vcruntime140_1.dll") {Copy-Item -LiteralPath (Join-Path $crt.FullName $lib) -Destination $dir}
    Copy-Item -Path "$($crt.Parent.FullName)\Microsoft.VC*.OpenMP\vcomp140.dll" -Destination $dir
    if (!(Test-Path "$dir/vcomp140.dll")) {throw "Missing OpenMP runtime"}
} finally {
    if ((Split-Path $work -Parent) -eq $env:TEMP -and (Split-Path $work -Leaf) -match '^codeoxta-voice-[0-9a-f-]{36}$') {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
