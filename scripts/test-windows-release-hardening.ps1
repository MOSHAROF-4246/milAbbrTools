param(
    [ValidateSet("Installed","Uninstalled")]
    [string]$Mode = "Installed"
)

$ErrorActionPreference = "SilentlyContinue"
$base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$catalogGuid = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
$shareName = "MilAbbrCatalog"
$failures = New-Object System.Collections.Generic.List[string]

function Check([bool]$Condition, [string]$Label) {
    if ($Condition) {
        Write-Host "[PASS] $Label"
    } else {
        Write-Host "[FAIL] $Label"
        $script:failures.Add($Label)
    }
}

function Info([string]$Label) {
    Write-Host "[INFO] $Label"
}

function RegValueExists([string]$Path, [string]$Name) {
    $p = Get-ItemProperty -Path $Path -Name $Name -ErrorAction SilentlyContinue
    return $null -ne $p
}

function Is-Administrator {
    try {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

$IsAdmin = Is-Administrator

Write-Host ""
Write-Host "Mil Abbr Tools - Windows Release Hardening Check"
Write-Host "================================================"
Write-Host "Mode: $Mode"
Write-Host "Administrator: $IsAdmin"
Write-Host ""

if ($Mode -eq "Installed") {
    Check (Test-Path (Join-Path $base "milabbr-runtime.exe")) "Runtime installed"
    Check (Test-Path (Join-Path $base "milabbr-launcher.exe")) "Hidden launcher installed"
    Check (Test-Path (Join-Path $base "web\index.html")) "Web app installed"
    Check (Test-Path (Join-Path $base "Catalog\MilAbbrTools.xml")) "Catalog manifest installed"

    $health = $null
    try {
        $health = (& curl.exe -k -sS -f --max-time 3 "https://localhost:34781/health" 2>$null)
    } catch {}
    Check ([bool]$health) "Runtime health endpoint responds"

    Check (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrToolsRuntime") "Hidden runtime startup registered"
    Check (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrToolsRepair") "User self-repair startup registered"
    Check (-not (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrTools")) "Legacy startup entry absent"

    $trusted = Get-Item "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$catalogGuid" -ErrorAction SilentlyContinue
    Check ($null -ne $trusted) "Office Trusted Catalog registered"

    $share = Get-SmbShare -Name $shareName -ErrorAction SilentlyContinue
    Check ($null -ne $share) "Local catalog SMB share exists"

    # RC3 and earlier created SYSTEM repair tasks. Public builds intentionally do
    # NOT keep these because their action lived under user-writable LocalAppData.
    # Querying those protected tasks from a normal shell can return Access Denied,
    # so perform the security cleanup check only from an elevated shell.
    if ($IsAdmin) {
        $task1 = Get-ScheduledTask -TaskName "Mil Abbr Tools Machine Repair - Startup" -ErrorAction SilentlyContinue
        $task2 = Get-ScheduledTask -TaskName "Mil Abbr Tools Machine Repair - 6H" -ErrorAction SilentlyContinue
        Check ($null -eq $task1) "Legacy SYSTEM startup repair task absent"
        Check ($null -eq $task2) "Legacy SYSTEM periodic repair task absent"
    } else {
        Info "Legacy SYSTEM task cleanup check skipped; rerun this QA script from PowerShell 'Run as administrator' for the full security check."
    }

    $uninstall = Get-Item "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MilAbbrTools" -ErrorAction SilentlyContinue
    Check ($null -ne $uninstall) "Windows uninstall registration exists"

    $cert = Get-ChildItem Cert:\CurrentUser\Root -ErrorAction SilentlyContinue |
        Where-Object { $_.Subject -like '*CN=Mil Abbr Tools Local CA*' }
    Check ($null -ne $cert) "Mil Abbr local CA is trusted"
} else {
    $proc = Get-Process milabbr-runtime -ErrorAction SilentlyContinue
    Check ($null -eq $proc) "Runtime process removed"
    Check (-not (Test-Path $base)) "Install folder removed"
    Check ($null -eq (Get-SmbShare -Name $shareName -ErrorAction SilentlyContinue)) "SMB share removed"
    Check ($null -eq (Get-Item "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$catalogGuid" -ErrorAction SilentlyContinue)) "Trusted Catalog registration removed"
    Check (-not (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrToolsRuntime")) "Runtime startup removed"
    Check (-not (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrToolsRepair")) "Repair startup removed"
    Check (-not (RegValueExists "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" "MilAbbrTools")) "Legacy startup removed"

    if ($IsAdmin) {
        $task1 = Get-ScheduledTask -TaskName "Mil Abbr Tools Machine Repair - Startup" -ErrorAction SilentlyContinue
        $task2 = Get-ScheduledTask -TaskName "Mil Abbr Tools Machine Repair - 6H" -ErrorAction SilentlyContinue
        Check ($null -eq $task1) "Legacy SYSTEM startup task removed"
        Check ($null -eq $task2) "Legacy SYSTEM periodic task removed"
    } else {
        Info "Legacy SYSTEM task cleanup check skipped; rerun from elevated PowerShell for the full security check."
    }

    Check ($null -eq (Get-Item "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MilAbbrTools" -ErrorAction SilentlyContinue)) "Windows uninstall registration removed"
    $cert = Get-ChildItem Cert:\CurrentUser\Root -ErrorAction SilentlyContinue |
        Where-Object { $_.Subject -like '*CN=Mil Abbr Tools Local CA*' }
    Check ($null -eq $cert) "Mil Abbr local CA removed"
}

Write-Host ""
if ($failures.Count -eq 0) {
    if (-not $IsAdmin) {
        Write-Host "ALL USER-LEVEL HARDENING CHECKS PASSED"
        Write-Host "Run this same script once from an elevated PowerShell to include the legacy SYSTEM-task security check."
    } else {
        Write-Host "ALL HARDENING CHECKS PASSED"
    }
    exit 0
}

Write-Host "$($failures.Count) CHECK(S) FAILED"
foreach ($f in $failures) { Write-Host " - $f" }
exit 2
