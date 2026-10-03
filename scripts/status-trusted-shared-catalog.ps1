$ErrorActionPreference = "SilentlyContinue"

$AddinId = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
$CatalogId = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
$ShareName = "MilAbbrCatalog"

$TrustedKey = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$CatalogId"
$DeveloperKey = "HKCU:\Software\Microsoft\Office\16.0\WEF\Developer"

Write-Host ""
Write-Host "Mil Abbr Tools - Shared Catalog Status"
Write-Host "======================================"
Write-Host ""

$trusted = Get-ItemProperty $TrustedKey

if ($trusted) {
    Write-Host "Trusted catalog: YES"
    Write-Host "URL:" $trusted.Url
    Write-Host "Flags:" $trusted.Flags
    Write-Host "Manifest reachable:" (Test-Path ($trusted.Url + "\MilAbbrTools.xml"))
} else {
    Write-Host "Trusted catalog: NO"
}

Write-Host ""

$developerValue = (Get-ItemProperty $DeveloperKey).$AddinId
Write-Host "Old Developer registration present:" ([bool]$developerValue)

Write-Host ""

$share = Get-SmbShare -Name $ShareName
if ($share) {
    Write-Host "SMB catalog share: YES"
    Write-Host "Share path:" $share.Path
} else {
    Write-Host "SMB catalog share: NO"
}

Write-Host ""

try {
    $health = (& curl.exe -k -sS -f --max-time 2 "https://localhost:34781/health" 2>$null)
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Runtime:" $health
    } else {
        Write-Host "Runtime: NOT REACHABLE"
    }
} catch {
    Write-Host "Runtime: NOT REACHABLE"
}
