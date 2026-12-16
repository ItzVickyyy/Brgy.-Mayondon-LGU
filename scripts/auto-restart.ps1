# Nightly restart of the Barangay Main PC. Run by the task made by register-restart-task.ps1.
# "shutdown /g" restarts and, when Windows allows it, signs the same user back in and locks the screen,
# so Docker Desktop and the program start again with nobody at the computer. No password is stored.
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$log = Join-Path $repoRoot "backups\auto-restart.log"
function Write-Log([string]$text) {
    try { Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date).ToString("yyyy-MM-dd HH:mm:ss"), $text) -Encoding UTF8 } catch { }
}

# Never restart during the working day (a late or hand-started task).
$time = (Get-Date).TimeOfDay
if ($time -lt [TimeSpan]"01:25" -or $time -ge [TimeSpan]"03:00") { Write-Log "not the restart hour: nothing done"; exit 0 }

# Do not cut off an update, a backup or a restore: wait up to 30 minutes, else leave it for tomorrow.
$busy = '\\(auto-update|update|scheduled-backup|backup-db|restore-db|test-backup-restore)\.ps1'
for ($minute = 0; ; $minute++) {
    $running = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match $busy })
    if (-not $running) { break }
    if ($minute -ge 30) { Write-Log "an update or backup is still running: no restart tonight"; exit 0 }
    Start-Sleep -Seconds 60
}

Write-Log "restarting"
& shutdown.exe /g /f /t 60 /c "Barangay Mayondon: nightly restart in 1 minute."
if ($LASTEXITCODE -ne 0) { Write-Log "Windows refused the restart (code $LASTEXITCODE)" }
exit $LASTEXITCODE
