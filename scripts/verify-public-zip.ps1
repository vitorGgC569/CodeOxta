param([Parameter(Mandatory=$true)][string]$Archive,
      [Parameter(Mandatory=$true)][string]$Stage)
$ErrorActionPreference = "Stop"
& node "$PSScriptRoot/public-media.cjs" --payload $Stage
if ($LASTEXITCODE) { throw "Invalid Public inventory" }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$receipt = Join-Path $Stage "PUBLIC-SHA256.json"
$expected = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$expected.Add("PUBLIC-SHA256.json", (Get-FileHash -LiteralPath $receipt).Hash)
# Avoid Windows PowerShell JSON length and property-count limits on large builds.
$inventory = & node -e "const r=require(process.argv[1]);for(const [k,v] of Object.entries(r.files))console.log(v+' '+Buffer.from(k).toString('base64'))" $receipt
if ($LASTEXITCODE) { throw "Unreadable Public manifest" }
foreach ($entry in $inventory) {
    $hash, $encoded = $entry.Split(' ',2)
    $expected.Add([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)), $hash)
}
$zip = [IO.Compression.ZipFile]::OpenRead($Archive)
$sha = [Security.Cryptography.SHA256]::Create()
try {
    foreach ($item in $zip.Entries) {
        $name = $item.FullName
        if (!$name.StartsWith("CodeOxta-Portable/",[StringComparison]::Ordinal) -or
            $name -match '\\|(^|/)\.\.?(/|$)|:|//' -or
            (($item.ExternalAttributes -shr 16) -band 0xf000) -eq 0xa000) { throw "Invalid ZIP path $name" }
        if ($name.EndsWith("/") -and $item.Length -eq 0) { continue }
        $key = $name.Substring("CodeOxta-Portable/".Length)
        if (!$expected.ContainsKey($key)) { throw "Unexpected or duplicate entry $name" }
        $stream = $item.Open()
        try { $actual = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace("-","") }
        finally { $stream.Dispose() }
        if ($actual -ne $expected[$key]) { throw "ZIP SHA-256 mismatch $name" }
        [void]$expected.Remove($key)
    }
    if ($expected.Count) { throw "Incomplete ZIP" }
} finally { $sha.Dispose(); $zip.Dispose() }
