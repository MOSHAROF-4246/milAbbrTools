param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$PackageDir = Join-Path $ProjectDir "release\local-distribution\MilAbbrTools-v$Version"

$required = @(
    "MilAbbrTools-Setup.exe",
    "MilAbbrTools-Setup-ARM64.exe",
    "START-HERE.txt",
    "README-BN.txt",
    "SHA256SUMS.txt",
    "release-manifest.json",
    "RELEASE-NOTES.txt"
)

$fail = 0

Write-Host ""
Write-Host "Mil Abbr Tools - LOCAL PACKAGE QA"
Write-Host "================================="
Write-Host ""

foreach ($name in $required) {
    $path = Join-Path $PackageDir $name
    if (Test-Path -LiteralPath $path) {
        Write-Host "[PASS] $name"
    } else {
        Write-Host "[FAIL] $name" -ForegroundColor Red
        $fail++
    }
}

$sumPath = Join-Path $PackageDir "SHA256SUMS.txt"
if (Test-Path $sumPath) {
    $sumText = Get-Content $sumPath -Raw
    foreach ($file in Get-ChildItem $PackageDir -File | Where-Object { $_.Name -ne "SHA256SUMS.txt" }) {
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($sumText -match [regex]::Escape($hash) -and $sumText -match [regex]::Escape($file.Name)) {
            Write-Host "[PASS] SHA-256 $($file.Name)"
        } else {
            Write-Host "[FAIL] SHA-256 $($file.Name)" -ForegroundColor Red
            $fail++
        }
    }
}

Write-Host ""
if ($fail -eq 0) {
    Write-Host "ALL LOCAL DISTRIBUTION CHECKS PASSED" -ForegroundColor Green
    exit 0
}

Write-Host "$fail LOCAL DISTRIBUTION CHECK(S) FAILED" -ForegroundColor Red
exit 1
