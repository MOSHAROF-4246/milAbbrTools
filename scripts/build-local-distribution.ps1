param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$ReleaseDir = Join-Path $ProjectDir "release"
$FinalBuilder = Join-Path $ScriptDir "build-final-windows-release.ps1"
$FinalQa = Join-Path $ScriptDir "test-final-windows-release.ps1"
$DistRoot = Join-Path $ReleaseDir "local-distribution"
$PackageDir = Join-Path $DistRoot "MilAbbrTools-v$Version"
$PackageZip = Join-Path $ReleaseDir "MilAbbrTools-Local-v$Version.zip"

if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    throw "Use a stable version such as 1.0.0."
}

if (-not (Test-Path $FinalBuilder)) {
    throw "Missing final Windows builder: $FinalBuilder"
}
if (-not (Test-Path $FinalQa)) {
    throw "Missing final Windows QA script: $FinalQa"
}

Write-Host ""
Write-Host "Mil Abbr Tools - LOCAL DISTRIBUTION BUILDER"
Write-Host "==========================================="
Write-Host "Version: $Version"
Write-Host ""

Write-Host "[1/5] Building final unsigned local release..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass `
    -File $FinalBuilder -Version $Version
if ($LASTEXITCODE -ne 0) {
    throw "Final Windows release build failed."
}

Write-Host "[2/5] Running final release QA..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass `
    -File $FinalQa -Version $Version
if ($LASTEXITCODE -ne 0) {
    throw "Final Windows QA failed."
}

$x64 = Join-Path $ReleaseDir "MilAbbrTools-Setup.exe"
$arm64 = Join-Path $ReleaseDir "MilAbbrTools-Setup-$Version-ARM64.exe"
$manifest = Join-Path $ReleaseDir "release-manifest.json"
$notes = Join-Path $ReleaseDir "RELEASE-NOTES-$Version.txt"

foreach ($required in @($x64,$arm64,$manifest,$notes)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Missing release artifact: $required"
    }
}

Write-Host "[3/5] Preparing local distribution folder..."
Remove-Item $PackageDir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $PackageDir | Out-Null

Copy-Item $x64 (Join-Path $PackageDir "MilAbbrTools-Setup.exe") -Force
Copy-Item $arm64 (Join-Path $PackageDir "MilAbbrTools-Setup-ARM64.exe") -Force
Copy-Item $manifest (Join-Path $PackageDir "release-manifest.json") -Force
Copy-Item $notes (Join-Path $PackageDir "RELEASE-NOTES.txt") -Force

# Optional Microsoft WebView2 Evergreen Standalone installers.
# If present, the Mil Abbr installer will now use these before trying Internet.
$redistDir = Join-Path $ProjectDir "packaging\windows\redist"
$x64WebView = Join-Path $redistDir "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
$armWebView = Join-Path $redistDir "MicrosoftEdgeWebView2RuntimeInstallerARM64.exe"

$offlineX64 = $false
$offlineArm = $false

if (Test-Path $x64WebView) {
    Copy-Item $x64WebView (Join-Path $PackageDir "MicrosoftEdgeWebView2RuntimeInstallerX64.exe") -Force
    $offlineX64 = $true
}
if (Test-Path $armWebView) {
    Copy-Item $armWebView (Join-Path $PackageDir "MicrosoftEdgeWebView2RuntimeInstallerARM64.exe") -Force
    $offlineArm = $true
}

$guide = @"
MIL ABBR TOOLS v$Version
LOCAL / OFFLINE DISTRIBUTION

For most Windows PCs (Intel/AMD 64-bit):
    Run: MilAbbrTools-Setup.exe

For Windows ARM64:
    Run: MilAbbrTools-Setup-ARM64.exe

Windows may show:
    "Windows protected your PC" / "Unknown publisher"

That is expected for this unsigned local release.
Choose:
    More info -> Run anyway

Then approve the Windows UAC prompt.

FIRST OFFICE USE
----------------
Open Word or PowerPoint.
If Office has not acquired Mil Abbr on this Windows profile yet:

    Add-ins / My Add-ins
    -> SHARED FOLDER
    -> Mil Abbr Tools
    -> Add

This is normally a one-time Office acquisition for that profile.

AFTER INSTALLATION
------------------
Mil Abbr runs from the local machine.
No Mil Abbr account, web hosting, or online activation is required.
After the local database is available, normal Word/PowerPoint use is offline.

WebView2:
    x64 offline redistributable included: $offlineX64
    ARM64 offline redistributable included: $offlineArm

If WebView2 is already installed, no action is required.
If WebView2 is missing and the matching offline redistributable is NOT included,
the first setup needs Internet access so Setup can download Microsoft's signed
WebView2 Evergreen bootstrapper.

REPAIR / UNINSTALL
------------------
Start Menu -> Mil Abbr Tools -> Check Mil Abbr Tools
Start Menu -> Mil Abbr Tools -> Repair Mil Abbr Tools
Windows Settings -> Apps -> Mil Abbr Tools -> Uninstall

Do not delete files from AppData manually while Mil Abbr is installed.
"@

$guide | Set-Content `
    -LiteralPath (Join-Path $PackageDir "START-HERE.txt") `
    -Encoding UTF8

$bnGuide = @"
MIL ABBR TOOLS v$Version - লোকাল ইনস্টল

সাধারণ Intel/AMD 64-bit Windows:
    MilAbbrTools-Setup.exe চালান।

Windows ARM64:
    MilAbbrTools-Setup-ARM64.exe চালান।

Windows যদি 'Windows protected your PC' / 'Unknown publisher' দেখায়:
    More info -> Run anyway

তারপর UAC prompt-এ Yes দিন।

প্রথমবার Word/PowerPoint-এ Mil Abbr না থাকলে:
    Add-ins / My Add-ins
    -> SHARED FOLDER
    -> Mil Abbr Tools
    -> Add

এটি সাধারণত একবারই করতে হবে।

Install হওয়ার পর Mil Abbr local machine থেকেই চলে।
কোনো Mil Abbr account, hosting বা online activation প্রয়োজন নেই।

WebView2:
    x64 offline redistributable included: $offlineX64
    ARM64 offline redistributable included: $offlineArm

WebView2 আগে থেকেই থাকলে Internet দরকার নেই।
WebView2 না থাকলে এবং offline redistributable package-এ না থাকলে শুধু প্রথম
setup-এর সময় Microsoft-এর WebView2 download করার জন্য Internet লাগবে।

Repair:
    Start Menu -> Mil Abbr Tools -> Repair Mil Abbr Tools

Uninstall:
    Windows Settings -> Apps -> Mil Abbr Tools -> Uninstall
"@

$bnGuide | Set-Content `
    -LiteralPath (Join-Path $PackageDir "README-BN.txt") `
    -Encoding UTF8

Write-Host "[4/5] Generating package SHA-256 manifest..."
$sumFile = Join-Path $PackageDir "SHA256SUMS.txt"
Get-ChildItem $PackageDir -File |
    Where-Object { $_.Name -ne "SHA256SUMS.txt" } |
    Sort-Object Name |
    ForEach-Object {
        $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $($_.Name)"
    } |
    Set-Content -LiteralPath $sumFile -Encoding ASCII

Write-Host "[5/5] Creating portable ZIP..."
Remove-Item $PackageZip -Force -ErrorAction SilentlyContinue
Compress-Archive `
    -Path (Join-Path $PackageDir "*") `
    -DestinationPath $PackageZip `
    -CompressionLevel Optimal `
    -Force

Write-Host ""
Write-Host "LOCAL DISTRIBUTION PACKAGE READY"
Write-Host "--------------------------------"
Write-Host "Folder:"
Write-Host "  $PackageDir"
Write-Host "ZIP:"
Write-Host "  $PackageZip"
Write-Host ""
Write-Host "x64 fully offline first-install support:" $offlineX64
Write-Host "ARM64 fully offline first-install support:" $offlineArm
Write-Host ""
Write-Host "For your normal Intel/AMD Windows users, distribute:"
Write-Host "  MilAbbrTools-Setup.exe"
Write-Host "or the complete ZIP if you want to include instructions/ARM64 support."
