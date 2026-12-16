# Registers the 1:15-5:00 AM AnyDesk support window on the Barangay Main PC.
# auto-update.ps1 runs this by itself; nobody has to be at the computer.
#   .\scripts\register-anydesk-task.ps1            turn the window on
#   .\scripts\register-anydesk-task.ps1 -Remove    turn it off (it stays off after updates)
param([switch]$Remove)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$backups = Join-Path $repoRoot "backups"
$off = Join-Path $backups "anydesk.off"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
$names = @("Mayondon AnyDesk Open", "Mayondon AnyDesk Watch", "Mayondon AnyDesk Close")

if ($Remove) {
    Set-Content -LiteralPath $off -Value "off" -Encoding ASCII
    foreach ($n in $names) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
    Write-Host "The AnyDesk support window is off."
    return
}
Remove-Item -LiteralPath $off -Force -ErrorAction SilentlyContinue

$userName = "$env:USERDOMAIN\$env:USERNAME"
$conhost = Join-Path $env:SystemRoot "System32\conhost.exe"
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $userName -LogonType Interactive

function Register-Step($name, $script, $at) {
    $action = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $repoRoot `
        -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot $script)`""
    $trigger = New-ScheduledTaskTrigger -Daily -At $at
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
        -Principal $principal -Force | Out-Null
}

Register-Step $names[0] "open-anydesk.ps1" "01:15"
Register-Step $names[2] "close-anydesk.ps1" "05:30"

# The watcher is the same daily trigger, repeating every 5 minutes until 5:00 AM.
$watchAction = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $repoRoot `
    -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'watch-anydesk.ps1')`""
$watchTrigger = New-ScheduledTaskTrigger -Daily -At "01:15"
$watchTrigger.Repetition.Interval = "PT5M"
$watchTrigger.Repetition.Duration = "PT3H45M"
Register-ScheduledTask -TaskName $names[1] -Action $watchAction -Trigger $watchTrigger -Settings $settings `
    -Principal $principal -Force | Out-Null

$publicDesktop = Join-Path $env:PUBLIC "Desktop"
if (Test-Path -LiteralPath $publicDesktop) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "stop-remote-support.cmd") `
        -Destination (Join-Path $publicDesktop "Stop remote support.cmd") -Force -ErrorAction SilentlyContinue
}
Write-Host "Registered: AnyDesk opens 1:15 AM, stays up till 5:00 AM, closes 5:30 AM."
