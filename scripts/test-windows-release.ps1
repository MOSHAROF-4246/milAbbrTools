$ErrorActionPreference = "SilentlyContinue"

$base = Join-Path $env:LOCALAPPDATA "MilAbbrTools"
$runtime = Join-Path $base "milabbr-runtime.exe"
$manifest = Join-Path $base "manifest\manifest-office-windows.xml"
$catalogManifest = Join-Path $base "Catalog\MilAbbrTools.xml"
$catalogId = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
$addinId = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
$catalogUrl = "\\$env:COMPUTERNAME\MilAbbrCatalog"
$trustedKey = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$catalogId"
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$wv2 = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

function Mark($name, $ok, $detail = "") {
    $state = if ($ok) { "PASS" } else { "FAIL" }
    if ($detail) {
        "{0,-34} {1,-5}  {2}" -f $name,$state,$detail
    } else {
        "{0,-34} {1,-5}" -f $name,$state
    }
}

Write-Host ""
Write-Host "Mil Abbr Tools - Windows Release Smoke Test"
Write-Host "============================================"
Write-Host ""

Mark "Runtime file" (Test-Path $runtime) $runtime
Mark "Office manifest" (Test-Path $manifest) $manifest
Mark "Catalog manifest" (Test-Path $catalogManifest) $catalogManifest
Mark "Catalog UNC reachable" (Test-Path "$catalogUrl\MilAbbrTools.xml") $catalogUrl

$tc = Get-ItemProperty $trustedKey
Mark "Trusted Catalog registry" ($null -ne $tc) $(if($tc){$tc.Url}else{""})
Mark "Trusted Catalog URL current" ($tc.Url -eq $catalogUrl) $catalogUrl
Mark "Trusted Catalog Flags=1" ($tc.Flags -eq 1) $(if($tc){"Flags=$($tc.Flags)"}else{""})

$run = Get-ItemProperty $runKey
Mark "Runtime auto-start" ([bool]$run.MilAbbrToolsRuntime)
Mark "Self-repair auto-start" ([bool]$run.MilAbbrToolsRepair)

$wvVersion = ""
foreach ($key in @(
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wv2",
    "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv2",
    "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv2"
)) {
    $v = (Get-ItemProperty $key).pv
    if ($v -and $v -ne "0.0.0.0") { $wvVersion = $v; break }
}
Mark "WebView2 Runtime" ([bool]$wvVersion) $wvVersion

$health = $null
try {
    $raw = (& curl.exe -k -sS -f --max-time 3 "https://localhost:34781/health" 2>$null)
    if ($LASTEXITCODE -eq 0 -and $raw) { $health = $raw | ConvertFrom-Json }
} catch {}
Mark "Runtime HTTPS health" ($health.status -eq "ok") $(if($health){"v$($health.version)"}else{""})
Mark "Mil Abbr CA trusted" ($health.caTrusted -eq $true) $(if($health){"CA days=$($health.caDaysRemaining)"}else{""})
Mark "TLS certificate healthy" ($health.tlsDaysRemaining -gt 30) $(if($health){"TLS days=$($health.tlsDaysRemaining)"}else{""})

$task1 = schtasks.exe /Query /TN "Mil Abbr Tools Machine Repair - Startup" 2>$null
$task2 = schtasks.exe /Query /TN "Mil Abbr Tools Machine Repair - 6H" 2>$null
Mark "Machine repair at startup" ($LASTEXITCODE -eq 0 -or [bool]$task1)
# Query second one again so LASTEXITCODE belongs to it.
$task2 = schtasks.exe /Query /TN "Mil Abbr Tools Machine Repair - 6H" 2>$null
Mark "Machine repair every 6 hours" ($LASTEXITCODE -eq 0 -or [bool]$task2)

$dev = (Get-ItemProperty "HKCU:\Software\Microsoft\Office\16.0\WEF\Developer").$addinId
Mark "Old Developer registration gone" (-not [bool]$dev)

Write-Host ""
Write-Host "Office restart test (manual):"
Write-Host "  1. Open Word -> Home -> Mil Abbr Tools"
Write-Host "  2. Quit Word fully and reopen"
Write-Host "  3. Repeat in PowerPoint"
Write-Host "  4. Restart Windows and repeat once"
Write-Host ""
