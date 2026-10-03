$ErrorActionPreference = "Stop"

$Project = Split-Path -Parent $PSScriptRoot
$AddinId = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
$CatalogId = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
$ShareName = "MilAbbrCatalog"

$Base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$CatalogPath = Join-Path $Base "Catalog"
$CatalogManifest = Join-Path $CatalogPath "MilAbbrTools.xml"

$SourceManifestCandidates = @(
    (Join-Path $Project "packaging\windows\manifest\manifest-office-windows.xml"),
    (Join-Path $Project "manifest\manifest-office-windows.xml"),
    (Join-Path $Base "manifest\manifest-office-windows.xml")
)

$SourceManifest = $SourceManifestCandidates |
    Where-Object { Test-Path $_ } |
    Select-Object -First 1

if (-not $SourceManifest) {
    throw "Mil Abbr Windows manifest was not found in the project or installed LocalAppData folder."
}

$running = @()
$running += Get-Process WINWORD -ErrorAction SilentlyContinue
$running += Get-Process POWERPNT -ErrorAction SilentlyContinue

if ($running.Count -gt 0) {
    throw "Please save your work and completely quit Word and PowerPoint before running this setup."
}

Write-Host ""
Write-Host "Mil Abbr Tools - Step 26B.8"
Write-Host "Local Trusted Shared Catalog"
Write-Host "======================================"
Write-Host ""

Write-Host "[1/7] Preparing local catalog..."
New-Item -ItemType Directory -Force -Path $CatalogPath | Out-Null
Copy-Item $SourceManifest $CatalogManifest -Force

if (-not (Select-String -Path $CatalogManifest -SimpleMatch "<Id>$AddinId</Id>" -Quiet)) {
    throw "The catalog manifest does not contain the expected permanent Mil Abbr Add-in ID."
}

Write-Host "[2/7] Creating the local Windows SMB share..."
$Helper = Join-Path $PSScriptRoot "setup-shared-catalog-admin.ps1"
if (-not (Test-Path $Helper)) {
    throw "Admin helper is missing: $Helper"
}

$ReadIdentity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

$argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $Helper + '" ' +
           '-CatalogPath "' + $CatalogPath + '" ' +
           '-ShareName "' + $ShareName + '" ' +
           '-ReadIdentity "' + $ReadIdentity + '"'

$admin = Start-Process `
    -FilePath "powershell.exe" `
    -Verb RunAs `
    -ArgumentList $argLine `
    -Wait `
    -PassThru

if ($admin.ExitCode -ne 0) {
    throw "Windows could not create the local Mil Abbr shared catalog. UAC/admin setup exit code: $($admin.ExitCode)"
}

$CatalogUrl = "\\$env:COMPUTERNAME\$ShareName"

Write-Host "[3/7] Verifying shared catalog access..."
$uncManifest = "$CatalogUrl\MilAbbrTools.xml"

$reachable = $false
for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep -Milliseconds 300
    if (Test-Path $uncManifest) {
        $reachable = $true
        break
    }
}

if (-not $reachable) {
    throw "The local catalog share was created, but Windows cannot read: $uncManifest"
}

Write-Host "[4/7] Registering Trusted Add-in Catalog for the CURRENT user..."
$TrustedRoot = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs"
$TrustedKey = Join-Path $TrustedRoot $CatalogId

New-Item -Path $TrustedKey -Force | Out-Null
New-ItemProperty -Path $TrustedKey -Name "Id" -Value $CatalogId -PropertyType String -Force | Out-Null
New-ItemProperty -Path $TrustedKey -Name "Url" -Value $CatalogUrl -PropertyType String -Force | Out-Null
New-ItemProperty -Path $TrustedKey -Name "Flags" -Value 1 -PropertyType DWord -Force | Out-Null

Write-Host "[5/7] Removing only the old Mil Abbr Developer registration..."
$DeveloperKey = "HKCU:\Software\Microsoft\Office\16.0\WEF\Developer"

if (Test-Path $DeveloperKey) {
    Remove-ItemProperty -Path $DeveloperKey -Name $AddinId -Force -ErrorAction SilentlyContinue
    Remove-Item -Path (Join-Path $DeveloperKey $AddinId) -Recurse -Force -ErrorAction SilentlyContinue

    $props = (Get-ItemProperty $DeveloperKey -ErrorAction SilentlyContinue).PSObject.Properties
    foreach ($prop in $props) {
        if ($prop.Name -like "PS*") { continue }
        $value = [string]$prop.Value
        if ($value -like "*MilAbbrTools*manifest-office-windows.xml*" -or
            $value -like "*MilAbbrTools.xml*") {
            Remove-ItemProperty -Path $DeveloperKey -Name $prop.Name -Force -ErrorAction SilentlyContinue
        }
    }
}

Write-Host "[6/7] Clearing only Mil Abbr ribbon validation metadata..."
$CustomUI = "HKCU:\Software\Microsoft\Office\16.0\Common\CustomUIValidationCache"

if (Test-Path $CustomUI) {
    $props = (Get-ItemProperty $CustomUI -ErrorAction SilentlyContinue).PSObject.Properties
    foreach ($prop in $props) {
        if ($prop.Name -like "$AddinId*") {
            Remove-ItemProperty -Path $CustomUI -Name $prop.Name -Force -ErrorAction SilentlyContinue
        }
    }
}

Write-Host "[7/7] Final verification..."
$catalog = Get-ItemProperty $TrustedKey

Write-Host ""
Write-Host "TRUSTED SHARED CATALOG READY"
Write-Host "----------------------------"
Write-Host "Catalog URL:" $catalog.Url
Write-Host "Catalog manifest:" $uncManifest
Write-Host "Catalog Flags:" $catalog.Flags
Write-Host "Developer registration removed:" (-not ((Get-ItemProperty $DeveloperKey -ErrorAction SilentlyContinue).$AddinId))
Write-Host ""

try {
    $healthRaw = (& curl.exe -k -sS -f --max-time 2 "https://localhost:34781/health" 2>$null)
    if ($LASTEXITCODE -eq 0 -and $healthRaw) {
        Write-Host "Runtime health:" $healthRaw
    } else {
        Write-Host "Runtime health: not currently reachable"
    }
} catch {
    Write-Host "Runtime health: not currently reachable"
}

Write-Host ""
Write-Host "NEXT - ONE-TIME OFFICE ACQUISITION"
Write-Host ""
Write-Host "1. Open Word."
Write-Host "2. Insert/Home > Add-ins or My Add-ins."
Write-Host "3. Open the SHARED FOLDER tab."
Write-Host "4. Select Mil Abbr Tools and choose Add."
Write-Host "5. Completely quit Word and reopen it."
Write-Host "6. Confirm Mil Abbr stays on Home WITHOUT adding it again."
Write-Host ""
Write-Host "Repeat the one-time Add in PowerPoint only if PowerPoint doesn't pick it up automatically."
Write-Host ""
