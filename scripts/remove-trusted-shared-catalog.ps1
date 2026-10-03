$ErrorActionPreference = "Stop"

$CatalogId = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
$AddinId = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
$ShareName = "MilAbbrCatalog"

$running = @()
$running += Get-Process WINWORD -ErrorAction SilentlyContinue
$running += Get-Process POWERPNT -ErrorAction SilentlyContinue
if ($running.Count -gt 0) {
    throw "Please quit Word and PowerPoint first."
}

$TrustedKey = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$CatalogId"
Remove-Item $TrustedKey -Recurse -Force -ErrorAction SilentlyContinue

$Helper = Join-Path $PSScriptRoot "remove-shared-catalog-admin.ps1"
$argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $Helper + '" -ShareName "' + $ShareName + '"'

$admin = Start-Process `
    -FilePath "powershell.exe" `
    -Verb RunAs `
    -ArgumentList $argLine `
    -Wait `
    -PassThru

if ($admin.ExitCode -ne 0) {
    throw "Shared catalog removal failed. Exit code: $($admin.ExitCode)"
}

Write-Host "Mil Abbr Trusted Shared Catalog configuration removed."
Write-Host "This does not remove the Mil Abbr runtime, database, or web app."
