# Force-ends every AnyDesk process at 5:30 AM (see register-anydesk-task.ps1), ending the nightly
# support window, then looks again: the log must not say "closed" while AnyDesk is still running.
# This task has no administrator rights, so it cannot end a process of an installed AnyDesk service;
# the log then says STILL RUNNING. Also clears the pause marker, so a "stood down" night does not
# carry over to tomorrow.
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
try {
    $had = @(Get-Process -Name "AnyDesk" -ErrorAction SilentlyContinue)
    if ($had.Count -gt 0) {
        $had | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 5
    }
    Remove-Item -LiteralPath (Join-Path $backups "anydesk.paused-today") -Force -ErrorAction SilentlyContinue
    $left = @(Get-Process -Name "AnyDesk" -ErrorAction SilentlyContinue)
    $result = if ($left.Count -gt 0) { "STILL RUNNING after force close (process id $($left.Id -join ', '))" }
              elseif ($had.Count -gt 0) { "closed for the night (was running)" }
              else { "closed for the night (was not running)" }
    Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) $result"
} catch {
    try { Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) close failed: $($_.Exception.Message)" } catch { }
}
