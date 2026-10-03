param(
    [Parameter(Mandatory=$true)][string]$CatalogPath,
    [Parameter(Mandatory=$true)][string]$ShareName,
    [Parameter(Mandatory=$true)][string]$ReadIdentity
)

$ErrorActionPreference = "Stop"

try {
    $server = Get-Service -Name LanmanServer -ErrorAction Stop
    if ($server.Status -ne "Running") {
        Start-Service -Name LanmanServer
        Start-Sleep -Milliseconds 500
    }

    $existing = Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue

    if ($existing -and ($existing.Path.TrimEnd('\') -ne $CatalogPath.TrimEnd('\'))) {
        Remove-SmbShare -Name $ShareName -Force -Confirm:$false
        $existing = $null
    }

    if (-not $existing) {
        New-SmbShare `
            -Name $ShareName `
            -Path $CatalogPath `
            -ReadAccess $ReadIdentity `
            -FolderEnumerationMode AccessBased | Out-Null
    }
    else {
        Grant-SmbShareAccess `
            -Name $ShareName `
            -AccountName $ReadIdentity `
            -AccessRight Read `
            -Force `
            -ErrorAction SilentlyContinue | Out-Null
    }

    exit 0
}
catch {
    Write-Error $_
    exit 5
}
