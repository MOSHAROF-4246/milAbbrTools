param(
    [string]$Version = "1.0.0-rc3"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$Packaging = Join-Path $ProjectDir "packaging\windows"
$Work = Join-Path $ProjectDir ".build\windows-final-setup"
$Release = Join-Path $ProjectDir "release"

Write-Host ""
Write-Host "Mil Abbr Tools - Final Windows Installer Builder"
Write-Host "================================================"
Write-Host ""
Write-Host "Version: $Version"
Write-Host ""

function Require-File([string]$Path) {
    if (-not (Test-Path $Path)) {
        throw "Missing required file: $Path"
    }
}

if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
    throw "Node.js is not installed or is not on PATH."
}

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw "npm.cmd is not available on PATH."
}

$RuntimeX64 = Join-Path $Packaging "bin\milabbr-runtime-windows-amd64.exe"
$RuntimeArm = Join-Path $Packaging "bin\milabbr-runtime-windows-arm64.exe"
$LauncherX64 = Join-Path $Packaging "bin\milabbr-launcher-windows-amd64.exe"
$LauncherArm = Join-Path $Packaging "bin\milabbr-launcher-windows-arm64.exe"
$StubX64 = Join-Path $Packaging "setup-stub\setup-stub-amd64.exe"
$StubArm = Join-Path $Packaging "setup-stub\setup-stub-arm64.exe"
$Manifest = Join-Path $Packaging "manifest\manifest-office-windows.xml"
$BuildMjs = Join-Path $Packaging "build-setup.mjs"
$VerifyMjs = Join-Path $Packaging "verify-setup.mjs"

@(
    $RuntimeX64, $RuntimeArm,
    $LauncherX64, $LauncherArm,
    $StubX64, $StubArm,
    $Manifest, $BuildMjs, $VerifyMjs
) | ForEach-Object { Require-File $_ }

Write-Host "[1/6] Building current Mil Abbr web app..."
Push-Location $ProjectDir
try {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) {
        throw "Vite production build failed."
    }
}
finally {
    Pop-Location
}

$DistIndex = Join-Path $ProjectDir "dist\index.html"
Require-File $DistIndex

if (Test-Path $Work) {
    Remove-Item $Work -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $Work, $Release | Out-Null

function Build-One {
    param(
        [string]$Arch,
        [string]$Stub,
        [string]$Runtime,
        [string]$Launcher,
        [string]$Output
    )

    $PayloadDir = Join-Path $Work "payload-$Arch"
    $ZipFile = Join-Path $Work "payload-$Arch.zip"

    Write-Host "[2/6] Preparing $Arch payload..."

    Remove-Item $PayloadDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $ZipFile -Force -ErrorAction SilentlyContinue

    New-Item -ItemType Directory -Force `
        -Path `
            (Join-Path $PayloadDir "web"), `
            (Join-Path $PayloadDir "manifest"), `
            (Join-Path $PayloadDir "Catalog") | Out-Null

    Copy-Item (Join-Path $ProjectDir "dist\*") `
        (Join-Path $PayloadDir "web") -Recurse -Force

    Copy-Item $Runtime `
        (Join-Path $PayloadDir "milabbr-runtime.exe") -Force

    Copy-Item $Launcher `
        (Join-Path $PayloadDir "milabbr-launcher.exe") -Force

    Copy-Item $Manifest `
        (Join-Path $PayloadDir "manifest\manifest-office-windows.xml") -Force

    Copy-Item $Manifest `
        (Join-Path $PayloadDir "Catalog\MilAbbrTools.xml") -Force

    Set-Content `
        -Path (Join-Path $PayloadDir "version.txt") `
        -Value $Version `
        -Encoding ASCII

    Write-Host "[3/6] Compressing $Arch payload..."
    Compress-Archive `
        -Path (Join-Path $PayloadDir "*") `
        -DestinationPath $ZipFile `
        -CompressionLevel Optimal `
        -Force

    Write-Host "[4/6] Creating $Arch Setup.exe..."
    & node.exe $BuildMjs $Stub $ZipFile $Output
    if ($LASTEXITCODE -ne 0) {
        throw "$Arch Setup.exe creation failed."
    }

    Write-Host "[5/6] Verifying $Arch Setup.exe..."
    & node.exe $VerifyMjs $Output
    if ($LASTEXITCODE -ne 0) {
        throw "$Arch Setup.exe verification failed."
    }

    Write-Host "[6/6] Calculating SHA-256..."
    $hash = (Get-FileHash -Path $Output -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $(Split-Path $Output -Leaf)" |
        Set-Content -Path "$Output.sha256" -Encoding ASCII
}

$OutX64 = Join-Path $Release "MilAbbrTools-Setup-$Version-x64.exe"
$OutArm = Join-Path $Release "MilAbbrTools-Setup-$Version-ARM64.exe"

Build-One -Arch "x64" `
    -Stub $StubX64 `
    -Runtime $RuntimeX64 `
    -Launcher $LauncherX64 `
    -Output $OutX64

Build-One -Arch "ARM64" `
    -Stub $StubArm `
    -Runtime $RuntimeArm `
    -Launcher $LauncherArm `
    -Output $OutArm

$DefaultSetup = Join-Path $Release "MilAbbrTools-Setup.exe"
Copy-Item $OutX64 $DefaultSetup -Force
Copy-Item "$OutX64.sha256" "$DefaultSetup.sha256" -Force

Write-Host ""
Write-Host "WINDOWS RELEASE CANDIDATE READY"
Write-Host "--------------------------------"
Write-Host "Intel/AMD Windows:"
Write-Host "  $DefaultSetup"
Write-Host ""
Write-Host "ARM64 Windows:"
Write-Host "  $OutArm"
Write-Host ""
Write-Host "Next: completely quit Word and PowerPoint, then run"
Write-Host "  release\MilAbbrTools-Setup.exe"
Write-Host ""
