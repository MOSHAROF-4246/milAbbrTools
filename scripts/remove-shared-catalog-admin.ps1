param(
    [Parameter(Mandatory=$true)][string]$ShareName
)

$ErrorActionPreference = "Stop"

try {
    if (Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue) {
        Remove-SmbShare -Name $ShareName -Force -Confirm:$false
    }
    exit 0
}
catch {
    Write-Error $_
    exit 5
}
