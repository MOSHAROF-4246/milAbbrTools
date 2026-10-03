$ErrorActionPreference = "Stop"

$Project = Split-Path -Parent $PSScriptRoot
$Base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$Data = Join-Path $Base "data"
$Web = Join-Path $Base "web"
$Runtime = Join-Path $Base "milabbr-runtime.exe"

Write-Host ""
Write-Host "Mil Abbr Tools - Step 26B.5"
Write-Host "PowerPoint Native Selection Bridge"
Write-Host "===================================="
Write-Host ""

Set-Location $Project

Write-Host "[1/5] Building Mil Abbr web app..."
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
    throw "npm build failed."
}

Write-Host "[2/5] Stopping old local runtime..."
Get-Process milabbr-runtime -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500

Write-Host "[3/5] Updating local web files..."
New-Item -ItemType Directory -Force -Path $Web | Out-Null
Remove-Item (Join-Path $Web "*") -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $Project "dist\*") $Web -Recurse -Force

Write-Host "[4/5] Installing Runtime 26.2.0..."
$RuntimeSource = Join-Path $Project "packaging\windows\bin\milabbr-runtime-windows-amd64.exe"

if (-not (Test-Path $RuntimeSource)) {
    throw "Windows x64 runtime not found: $RuntimeSource"
}

Copy-Item $RuntimeSource $Runtime -Force

$argsLine = "--serve --data-dir `"$Data`" --web-dir `"$Web`" --port 34781"

Start-Process `
    -FilePath $Runtime `
    -ArgumentList $argsLine `
    -WindowStyle Hidden

Write-Host "[5/5] Checking local runtime..."

$ready = $false
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 300
    try {
        $health = Invoke-WebRequest `
            "https://localhost:34781/health" `
            -UseBasicParsing `
            -TimeoutSec 2

        if ($health.StatusCode -eq 200) {
            $ready = $true
            break
        }
    } catch {}
}

if (-not $ready) {
    throw "Mil Abbr runtime did not start."
}

Write-Host ""
Write-Host "STEP 26B.5 APPLIED SUCCESSFULLY"
Write-Host "Runtime: https://localhost:34781/health"
Write-Host ""
Write-Host "Now completely quit and reopen PowerPoint."
Write-Host ""
Write-Host "Test 1: place the cursor point inside a word."
Write-Host "Test 2: select a whole text shape."
Write-Host ""
