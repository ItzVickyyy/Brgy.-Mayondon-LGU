# Runs every 5 minutes from 1:15 AM to 5:00 AM (see register-anydesk-task.ps1). If AnyDesk
# is not running, it reopens it -- unless staff stood it down for tonight by double-clicking
# "Stop remote support.cmd" on the Desktop, in which case this script leaves it closed and
# does not try again until tomorrow's 1:15 AM.
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
$pauseFile = Join-Path $backups "anydesk.paused-today"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
. (Join-Path $PSScriptRoot "anydesk-common.ps1")
try {
    $today = (Get-Date).ToString("yyyy-MM-dd")
    if ((Test-Path -LiteralPath $pauseFile) -and (Get-Content -LiteralPath $pauseFile -TotalCount 1) -eq $today) {
        return
    }
    if (Get-Process -Name "AnyDesk" -ErrorAction SilentlyContinue) { return }
    $exe = Find-AnyDesk
    if (-not $exe) { throw "AnyDesk.exe was not found" }
    Start-Process -FilePath $exe
    Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) reopened (was closed) $exe"
} catch {
    try { Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) watch check failed: $($_.Exception.Message)" } catch { }
}
