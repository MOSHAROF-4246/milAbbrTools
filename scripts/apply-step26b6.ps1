$ErrorActionPreference = "Stop"

$Project = Split-Path -Parent $PSScriptRoot
$Base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$Data = Join-Path $Base "data"
$Web = Join-Path $Base "web"
$Runtime = Join-Path $Base "milabbr-runtime.exe"
$OutLog = Join-Path $Base "runtime-26.2.1-out.log"
$ErrLog = Join-Path $Base "runtime-26.2.1-error.log"

Write-Host ""
Write-Host "Mil Abbr Tools - Step 26B.6"
Write-Host "Adaptive PowerPoint Multi-Shape Fix"
Write-Host "========================================"
Write-Host ""

Set-Location $Project

$officeRunning = @()
$officeRunning += Get-Process POWERPNT -ErrorAction SilentlyContinue
$officeRunning += Get-Process WINWORD -ErrorAction SilentlyContinue

if ($officeRunning.Count -gt 0) {
    throw "Please save your work and completely quit Word and PowerPoint, then run this script again."
}

Write-Host "[1/6] Building current Mil Abbr app..."
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
    throw "npm build failed."
}

Write-Host "[2/6] Stopping old Mil Abbr runtime..."
Get-Process milabbr-runtime -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 700

# If an orphan listener still owns the Mil Abbr port, stop only that process.
$listener = Get-NetTCPConnection -LocalPort 34781 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    foreach ($item in $listener) {
        $proc = Get-Process -Id $item.OwningProcess -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -eq "milabbr-runtime") {
            Stop-Process -Id $item.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    }
    Start-Sleep -Milliseconds 500
}

Write-Host "[3/6] Updating local web files..."
New-Item -ItemType Directory -Force -Path $Web | Out-Null
Remove-Item (Join-Path $Web "*") -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $Project "dist\*") $Web -Recurse -Force

Write-Host "[4/6] Installing adaptive runtime 26.2.1..."
$arch = $env:PROCESSOR_ARCHITECTURE
if ($arch -eq "ARM64") {
    $RuntimeSource = Join-Path $Project "packaging\windows\bin\milabbr-runtime-windows-arm64.exe"
} else {
    $RuntimeSource = Join-Path $Project "packaging\windows\bin\milabbr-runtime-windows-amd64.exe"
}

if (-not (Test-Path $RuntimeSource)) {
    throw "Runtime binary not found: $RuntimeSource"
}

Copy-Item $RuntimeSource $Runtime -Force

Write-Host "Runtime version:"
& $Runtime --version

Write-Host "[5/6] Refreshing Windows auto-start..."
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$startupCommand = "`"$Runtime`" --serve --data-dir `"$Data`" --web-dir `"$Web`" --port 34781"
New-ItemProperty -Path $runKey -Name "MilAbbrTools" -Value $startupCommand -PropertyType String -Force | Out-Null

Write-Host "[6/6] Starting and checking runtime..."
Remove-Item $OutLog,$ErrLog -Force -ErrorAction SilentlyContinue
$argsLine = "--serve --data-dir `"$Data`" --web-dir `"$Web`" --port 34781"
$p = Start-Process `
    -FilePath $Runtime `
    -ArgumentList $argsLine `
    -WindowStyle Hidden `
    -RedirectStandardOutput $OutLog `
    -RedirectStandardError $ErrLog `
    -PassThru

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 350
    $p.Refresh()
    if ($p.HasExited) { break }

    try {
        $health = Invoke-WebRequest "https://localhost:34781/health" -UseBasicParsing -TimeoutSec 2
        if ($health.StatusCode -eq 200) {
            $ready = $true
            break
        }
    } catch {}
}

if (-not $ready) {
    Write-Host ""
    Write-Host "Runtime failed to become ready."
    if (Test-Path $ErrLog) {
        Write-Host "--- Runtime error log ---"
        Get-Content $ErrLog
    }
    throw "Mil Abbr runtime 26.2.1 did not start."
}

Write-Host ""
Write-Host "STEP 26B.6 APPLIED SUCCESSFULLY"
Write-Host ""
Write-Host "This build uses capability detection:"
Write-Host "  Modern PowerPoint API -> Office.js formatting-safe engine"
Write-Host "  Older Windows PowerPoint -> native selection bridge"
Write-Host "  Basic selection-only hosts -> Common Office Selection API"
Write-Host ""
Write-Host "Now reopen PowerPoint and test multi-shape selection + Convert."
Write-Host ""
