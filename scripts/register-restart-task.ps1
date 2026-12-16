# Registers the nightly restart. auto-update.ps1 runs this by itself on the Barangay Main PC.
#   .\scripts\register-restart-task.ps1            turn the 1:30 AM restart on
#   .\scripts\register-restart-task.ps1 -Remove    turn it off (it stays off after updates)
param([switch]$Remove, [string]$TaskName = "Mayondon Nightly Restart")
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
$off = Join-Path $backups "auto-restart.off"
New-Item -ItemType Directory -Path $backups -Force | Out-Null

if ($Remove) {
    Set-Content -LiteralPath $off -Value "off" -Encoding ASCII
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "The nightly restart is off."
    return
}
Remove-Item -LiteralPath $off -Force -ErrorAction SilentlyContinue

$userName = "$env:USERDOMAIN\$env:USERNAME"
$script = Join-Path $PSScriptRoot "auto-restart.ps1"
$conhost = Join-Path $env:SystemRoot "System32\conhost.exe"
$action = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $repoRoot `
    -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Daily -At "01:30"
# No -StartWhenAvailable on purpose: a PC that was off at 1:30 must not restart when it is turned on.
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $userName -LogonType Interactive
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Force | Out-Null
Write-Host "Scheduled task '$TaskName' registered: restarts this computer at 1:30 AM."
