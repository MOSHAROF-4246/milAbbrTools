param(
    [string]$Version = "1.0.0",
    [switch]$RequireSignature
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$ReleaseDir = Join-Path $ProjectDir "release"
$Verifier = Join-Path $ProjectDir "packaging\windows\verify-setup.mjs"

$files = @(
    (Join-Path $ReleaseDir "MilAbbrTools-Setup.exe"),
    (Join-Path $ReleaseDir "MilAbbrTools-Setup-$Version-x64.exe"),
    (Join-Path $ReleaseDir "MilAbbrTools-Setup-$Version-ARM64.exe")
)

$failures = @()

function Pass([string]$Message) {
    Write-Host "[PASS] $Message" -ForegroundColor Green
}
function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    $script:failures += $Message
}

Write-Host ""
Write-Host "Mil Abbr Tools - Final Release QA"
Write-Host "================================="
Write-Host "Version: $Version"
Write-Host "Require signature: $RequireSignature"
Write-Host ""

foreach ($file in $files) {
    $name = Split-Path $file -Leaf

    if (-not (Test-Path -LiteralPath $file)) {
        Fail "$name exists"
        continue
    }
    Pass "$name exists"

    & node.exe $Verifier $file *> $null
    if ($LASTEXITCODE -eq 0) {
        Pass "$name payload integrity"
    } else {
        Fail "$name payload integrity"
    }

    $sig = Get-AuthenticodeSignature -FilePath $file
    if ($RequireSignature) {
        if ($sig.Status -eq "Valid") {
            Pass "$name Authenticode signature valid"
        } else {
            Fail "$name Authenticode signature valid (status: $($sig.Status))"
        }
    } else {
        Write-Host "[INFO] $name Authenticode: $($sig.Status)"
    }
}

$manifestPath = Join-Path $ReleaseDir "release-manifest.json"
$checksumsPath = Join-Path $ReleaseDir "SHA256SUMS.txt"

if (Test-Path -LiteralPath $manifestPath) {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    if ($manifest.version -eq $Version -and $manifest.channel -eq "stable") {
        Pass "release manifest version/channel"
    } else {
        Fail "release manifest version/channel"
    }
} else {
    Fail "release manifest exists"
}

if (Test-Path -LiteralPath $checksumsPath) {
    $sumText = Get-Content -LiteralPath $checksumsPath -Raw
    foreach ($file in $files) {
        if (-not (Test-Path -LiteralPath $file)) { continue }
        $name = Split-Path $file -Leaf
        $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($sumText -match [regex]::Escape($hash) -and $sumText -match [regex]::Escape($name)) {
            Pass "$name SHA-256 published"
        } else {
            Fail "$name SHA-256 published"
        }
    }
} else {
    Fail "SHA256SUMS.txt exists"
}

Write-Host ""
if ($failures.Count -eq 0) {
    Write-Host "ALL FINAL RELEASE CHECKS PASSED" -ForegroundColor Green
    exit 0
}

Write-Host "$($failures.Count) FINAL RELEASE CHECK(S) FAILED" -ForegroundColor Red
foreach ($f in $failures) {
    Write-Host " - $f"
}
exit 1
