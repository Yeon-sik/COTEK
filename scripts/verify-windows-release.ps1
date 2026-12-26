param([string]$TargetDirectory = $env:CARGO_TARGET_DIR)
$ErrorActionPreference = "Stop"

# npm may forward a PowerShell 7 module path into Windows PowerShell 5.1.
if ($PSVersionTable.PSEdition -eq "Desktop") {
    Import-Module (Join-Path $PSHOME "Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1")
    Import-Module (Join-Path $PSHOME "Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1")
}
$tauri = Join-Path $PSScriptRoot "..\src-tauri"
$config = Get-Content -LiteralPath (Join-Path $tauri "tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $TargetDirectory) { $TargetDirectory = Join-Path $tauri "target" }
$filename = "{0}_{1}_x64-setup.exe" -f $config.productName, $config.version
$installer = Join-Path $TargetDirectory "release\bundle\nsis\$filename"
$resolvedInstaller = Resolve-Path -LiteralPath $installer -ErrorAction Stop
$signature = Get-AuthenticodeSignature -LiteralPath $resolvedInstaller.Path
Write-Output "Windows installer $filename SHA256 $((Get-FileHash -LiteralPath $resolvedInstaller.Path).Hash)"

if ($signature.Status -ne "Valid") {
    throw "Windows release is not trusted-signed: $($signature.Status). Configure Authenticode signing before distribution."
}

Write-Output "Windows release signature is valid: $($resolvedInstaller.Path)"
