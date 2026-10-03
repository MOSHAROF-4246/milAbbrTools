param(
    [string]$Version = "1.0.0",
    [switch]$Sign,
    [string]$CertificateThumbprint = "",
    [ValidateSet("CurrentUser","LocalMachine")]
    [string]$CertificateStore = "CurrentUser",
    [string]$TimestampUrl = "http://timestamp.digicert.com",
    [string]$SignToolPath = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$ReleaseDir = Join-Path $ProjectDir "release"
$Builder = Join-Path $ScriptDir "build-windows-setup.ps1"
$Verifier = Join-Path $ProjectDir "packaging\windows\verify-setup.mjs"

function Require-File([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Missing required file: $Path"
    }
}

function Find-SignTool {
    param([string]$ExplicitPath)

    if ($ExplicitPath) {
        Require-File $ExplicitPath
        return $ExplicitPath
    }

    $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
    if (Test-Path $kits) {
        $candidate = Get-ChildItem $kits -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
            Sort-Object FullName -Descending |
            Select-Object -First 1
        if ($candidate) { return $candidate.FullName }
    }

    throw "SignTool.exe was not found. Install the Windows SDK or pass -SignToolPath."
}

function Sign-File {
    param(
        [string]$SignTool,
        [string]$File,
        [string]$Thumbprint,
        [string]$Store,
        [string]$Timestamp
    )

    if (-not $Thumbprint) {
        throw "-CertificateThumbprint is required when -Sign is used."
    }

    $args = @("sign", "/fd", "SHA256", "/sha1", $Thumbprint)

    if ($Store -eq "LocalMachine") {
        $args += "/sm"
    }

    if ($Timestamp) {
        $args += @("/tr", $Timestamp, "/td", "SHA256")
    }

    $args += $File

    & $SignTool @args
    if ($LASTEXITCODE -ne 0) {
        throw "Authenticode signing failed: $File"
    }

    & $SignTool verify /pa /v $File
    if ($LASTEXITCODE -ne 0) {
        throw "Authenticode verification failed: $File"
    }
}


function Sync-DefaultInstaller {
    param(
        [Parameter(Mandatory=$true)][string]$Source,
        [Parameter(Mandatory=$true)][string]$Destination
    )

    # build-windows-setup.ps1 already creates the generic x64 installer.
    # If it is already byte-identical to the versioned x64 artifact, do not
    # touch it. This also avoids transient Windows Defender/Explorer locks.
    if (Test-Path -LiteralPath $Destination) {
        try {
            $sourceHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash
            $destHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash
            if ($sourceHash -eq $destHash) {
                Write-Host "Default installer is already synchronized; copy skipped."
                return
            }
        } catch {
            # Continue to retry replacement below.
        }
    }

    $temp = "$Destination.new"
    Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue

    $lastError = $null
    for ($attempt = 1; $attempt -le 20; $attempt++) {
        try {
            Copy-Item -LiteralPath $Source -Destination $temp -Force
            Move-Item -LiteralPath $temp -Destination $Destination -Force
            Write-Host "Default installer synchronized."
            return
        }
        catch {
            $lastError = $_
            Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
            if ($attempt -lt 20) {
                Write-Host "Default installer is temporarily locked; retry $attempt/20..."
                Start-Sleep -Milliseconds 750
            }
        }
    }

    $locking = @()
    try {
        $locking = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
            Where-Object {
                $_.ExecutablePath -and
                ([string]::Equals($_.ExecutablePath, $Destination,
                    [System.StringComparison]::OrdinalIgnoreCase))
            } |
            Select-Object ProcessId, Name, ExecutablePath
    } catch {}

    if ($locking) {
        $details = ($locking | ForEach-Object {
            "PID $($_.ProcessId) $($_.Name)"
        }) -join ", "
        throw "MilAbbrTools-Setup.exe is still running/locked ($details). Close it and rerun the release build."
    }

    throw "Could not replace MilAbbrTools-Setup.exe after 20 retries. Windows may still be scanning or locking the file. Close any installer window and the release folder, wait a few seconds, then rerun. Last error: $($lastError.Exception.Message)"
}

if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    throw "Final release version must be stable SemVer like 1.0.0 (no -rc suffix)."
}

Require-File $Builder
Require-File $Verifier

Write-Host ""
Write-Host "Mil Abbr Tools - FINAL WINDOWS RELEASE"
Write-Host "======================================"
Write-Host "Version: $Version"
Write-Host "Signing requested: $Sign"
Write-Host ""

Write-Host "[1/7] Building tested Windows installers..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Builder -Version $Version
if ($LASTEXITCODE -ne 0) {
    throw "Windows installer build failed."
}

$X64 = Join-Path $ReleaseDir "MilAbbrTools-Setup-$Version-x64.exe"
$Arm = Join-Path $ReleaseDir "MilAbbrTools-Setup-$Version-ARM64.exe"
$Default = Join-Path $ReleaseDir "MilAbbrTools-Setup.exe"

Require-File $X64
Require-File $Arm

Write-Host "[2/7] Verifying unsigned payloads..."
foreach ($file in @($X64, $Arm)) {
    & node.exe $Verifier $file
    if ($LASTEXITCODE -ne 0) {
        throw "Payload verification failed before signing: $file"
    }
}

$signingState = "Unsigned"
if ($Sign) {
    Write-Host "[3/7] Authenticode signing..."
    $signtool = Find-SignTool -ExplicitPath $SignToolPath
    Write-Host "SignTool: $signtool"

    Sign-File -SignTool $signtool -File $X64 `
        -Thumbprint $CertificateThumbprint `
        -Store $CertificateStore `
        -Timestamp $TimestampUrl

    Sign-File -SignTool $signtool -File $Arm `
        -Thumbprint $CertificateThumbprint `
        -Store $CertificateStore `
        -Timestamp $TimestampUrl

    $signingState = "Signed"
} else {
    Write-Host "[3/7] Signing skipped."
    Write-Warning "This is an UNSIGNED build. Do not use it as the final public download."
}

# Keep the generic installer byte-identical to the final x64 artifact.
# The builder may already have created the same bytes; if so, skip the write.
# If signing changed x64, replace the generic file with retry protection.
Sync-DefaultInstaller -Source $X64 -Destination $Default

Write-Host "[4/7] Verifying final (possibly signed) payloads..."
foreach ($file in @($X64, $Arm, $Default)) {
    & node.exe $Verifier $file
    if ($LASTEXITCODE -ne 0) {
        throw "Payload verification failed after release finalization: $file"
    }
}

Write-Host "[5/7] Generating SHA-256 release checksums..."
$artifacts = @()
foreach ($file in @($Default, $X64, $Arm)) {
    $item = Get-Item -LiteralPath $file
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    $sig = Get-AuthenticodeSignature -FilePath $file

    $artifacts += [pscustomobject]@{
        file = $item.Name
        architecture = if ($item.Name -match 'ARM64') { "arm64" } else { "x64" }
        bytes = $item.Length
        sha256 = $hash
        authenticodeStatus = [string]$sig.Status
        signerSubject = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { $null }
    }
}

$checksumPath = Join-Path $ReleaseDir "SHA256SUMS.txt"
$artifacts |
    ForEach-Object { "$($_.sha256)  $($_.file)" } |
    Set-Content -LiteralPath $checksumPath -Encoding ASCII

Write-Host "[6/7] Writing release manifest..."
$manifest = [ordered]@{
    product = "Mil Abbr Tools"
    version = $Version
    channel = "stable"
    generatedAtUtc = [DateTime]::UtcNow.ToString("o")
    addinId = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
    runtimeEndpoint = "https://localhost:34781"
    signing = $signingState
    artifacts = $artifacts
}

$manifestPath = Join-Path $ReleaseDir "release-manifest.json"
$manifest | ConvertTo-Json -Depth 6 |
    Set-Content -LiteralPath $manifestPath -Encoding UTF8

$notes = @"
Mil Abbr Tools v$Version
Windows Stable Release

Included:
- Intel/AMD x64 installer: MilAbbrTools-Setup.exe
- Versioned x64 installer: MilAbbrTools-Setup-$Version-x64.exe
- ARM64 installer: MilAbbrTools-Setup-$Version-ARM64.exe
- SHA256SUMS.txt
- release-manifest.json

Windows release architecture:
- hidden local runtime
- self-healing local HTTPS identity
- Trusted Shared Folder Office acquisition
- adaptive Word/PowerPoint compatibility
- user-level startup repair
- clean uninstall/reinstall lifecycle

Signing status: $signingState
"@
$notesPath = Join-Path $ReleaseDir "RELEASE-NOTES-$Version.txt"
$notes | Set-Content -LiteralPath $notesPath -Encoding UTF8

Write-Host "[7/7] Creating distribution bundle..."
$bundle = Join-Path $ReleaseDir "MilAbbrTools-Windows-$Version.zip"
Remove-Item -LiteralPath $bundle -Force -ErrorAction SilentlyContinue

Compress-Archive `
    -Path $Default, $X64, $Arm, $checksumPath, $manifestPath, $notesPath `
    -DestinationPath $bundle `
    -CompressionLevel Optimal `
    -Force

Write-Host ""
Write-Host "FINAL WINDOWS RELEASE PACKAGE READY"
Write-Host "-----------------------------------"
Write-Host "Signing: $signingState"
Write-Host "Default installer:"
Write-Host "  $Default"
Write-Host "Distribution bundle:"
Write-Host "  $bundle"
Write-Host ""
if (-not $Sign) {
    Write-Host "IMPORTANT: This build is unsigned and should remain a release candidate."
    Write-Host "Obtain a trusted code-signing certificate, then rerun this script with -Sign."
}
