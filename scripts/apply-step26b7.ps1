$ErrorActionPreference = "Stop"

$Project = Split-Path -Parent $PSScriptRoot
$Base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$Data = Join-Path $Base "data"
$Web = Join-Path $Base "web"
$Runtime = Join-Path $Base "milabbr-runtime.exe"

Write-Host ""
Write-Host "Mil Abbr Tools - Step 26B.7"
Write-Host "Self-Healing HTTPS Certificate Lifecycle"
Write-Host "=========================================="
Write-Host ""

Set-Location $Project

$officeRunning = @()
$officeRunning += Get-Process POWERPNT -ErrorAction SilentlyContinue
$officeRunning += Get-Process WINWORD -ErrorAction SilentlyContinue
if ($officeRunning.Count -gt 0) {
    throw "Please save your work and completely quit Word and PowerPoint, then run this script again."
}

Write-Host "[1/5] Stopping current Mil Abbr runtime..."
Get-Process milabbr-runtime -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 700

Write-Host "[2/5] Installing self-healing runtime 26.3.0..."
if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") {
    $RuntimeSource = Join-Path $Project "packaging\windows\bin\milabbr-runtime-windows-arm64.exe"
} else {
    $RuntimeSource = Join-Path $Project "packaging\windows\bin\milabbr-runtime-windows-amd64.exe"
}

if (-not (Test-Path $RuntimeSource)) {
    throw "Runtime binary not found: $RuntimeSource"
}

New-Item -ItemType Directory -Force -Path $Base,$Data | Out-Null
Copy-Item $RuntimeSource $Runtime -Force
& $Runtime --version

Write-Host "[3/5] Validating/repairing local HTTPS identity..."
& $Runtime --init-cert --data-dir $Data
if ($LASTEXITCODE -ne 0) {
    throw "Certificate lifecycle initialization failed."
}

Write-Host "[4/5] Refreshing Windows auto-start..."
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$startupCommand = "`"$Runtime`" --serve --data-dir `"$Data`" --web-dir `"$Web`" --port 34781"
New-ItemProperty -Path $runKey -Name "MilAbbrTools" -Value $startupCommand -PropertyType String -Force | Out-Null

Write-Host "[5/5] Starting and checking runtime..."
$argsLine = "--serve --data-dir `"$Data`" --web-dir `"$Web`" --port 34781"
Start-Process -FilePath $Runtime -ArgumentList $argsLine -WindowStyle Hidden

$health = $null
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 300
    try {
        $raw = (& curl.exe -k -sS -f --max-time 2 "https://localhost:34781/health" 2>$null)
        if ($LASTEXITCODE -eq 0 -and $raw) {
            $health = $raw | ConvertFrom-Json
            if ($health.status -eq "ok") { break }
        }
    } catch {}
}

if ($null -eq $health -or $health.status -ne "ok") {
    throw "Mil Abbr runtime 26.3.0 health check failed."
}

Write-Host ""
Write-Host "STEP 26B.7 APPLIED SUCCESSFULLY"
Write-Host ""
Write-Host "Runtime:" $health.version
Write-Host "CA trusted:" $health.caTrusted
Write-Host "CA days remaining:" $health.caDaysRemaining
Write-Host "TLS days remaining:" $health.tlsDaysRemaining
Write-Host ""
Write-Host "The runtime will now re-check certificate trust and expiry every 6 hours."
Write-Host "Server certificates renew automatically before expiry."
Write-Host "If the local CA is rotated, the replacement leaf is re-issued and trusted automatically."
Write-Host ""
Write-Host "You can now reopen Word and PowerPoint."
Write-Host ""
