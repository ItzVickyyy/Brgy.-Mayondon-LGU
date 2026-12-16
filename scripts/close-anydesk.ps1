# Closes AnyDesk at 5:30 AM (see register-anydesk-task.ps1), ending the nightly support window.
# Stop-Process does not show the "are you sure" prompt, so this needs no -Force to be quiet.
# Also clears the pause marker, so a "stood down" night does not carry over to tomorrow.
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
try {
    $had = Get-Process -Name "AnyDesk" -ErrorAction SilentlyContinue
    if ($had) { Stop-Process -Name "AnyDesk" -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath (Join-Path $backups "anydesk.paused-today") -Force -ErrorAction SilentlyContinue
    Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) closed for the night ($(if ($had) {'was running'} else {'was not running'}))"
} catch {
    try { Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) close failed: $($_.Exception.Message)" } catch { }
}
