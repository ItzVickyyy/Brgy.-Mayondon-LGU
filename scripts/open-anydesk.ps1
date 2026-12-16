# Opens AnyDesk on the Barangay Main PC. Runs at 1:15 AM via Task Scheduler
# (see register-anydesk-task.ps1), for remote support. Only opens a program that is already there.
# Staff: to stand it down for tonight, double-click "Stop remote support.cmd" on the Desktop.
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
. (Join-Path $PSScriptRoot "anydesk-common.ps1")
try {
    $exe = Find-AnyDesk
    if (-not $exe) { throw "AnyDesk.exe was not found" }
    Start-Process -FilePath $exe
    Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) opened $exe"
} catch {
    try { Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) not opened: $($_.Exception.Message)" } catch { }
}
