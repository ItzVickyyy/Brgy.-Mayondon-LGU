# Register (or remove) the Windows Task Scheduler task "Mayondon Auto Update" (docs/08 section H).
# The task starts update-watcher.ps1 when this Windows user signs in; the watcher keeps running,
# without a window (and is started again within 5 minutes if it stops), and
#   - installs the approved version only inside the update windows: three times a day, 5 PM,
#     1 AM and 9 AM (from each time in -Time, for 3 hours),
#   - looks for a new version every 15 minutes and tells the program (its notification then
#     shows an Update button for administrators),
#   - installs at once when an administrator presses that Update button.
#   .\scripts\register-update-task.ps1                    # windows from 17:00, 01:00 and 09:00
#   .\scripts\register-update-task.ps1 -Time 17:00,01:00,09:00
#   .\scripts\register-update-task.ps1 -Time 02:00       # one window a day
#   .\scripts\register-update-task.ps1 -Ref master        # NOT recommended, see below
#   .\scripts\register-update-task.ps1 -Unregister
# Test it afterwards:  .\scripts\auto-update.ps1 -CheckOnly
# An older computer has the task from before this change (daily at 12:30, no watcher): run this
# script once to replace it.
#
# The task installs only the commit that the branch given by -Ref (default
# "Production") points to. That branch holds approved releases only (docs/05
# section 2); the team creates it on purpose with "git push origin master:Production"
# when a version is approved. Until it exists the task finds nothing to install.
# Pointing -Ref at "master" would put every unreviewed change on the real computer.
#
# The task runs only while this Windows user is signed in (Docker Desktop is started
# by that sign-in), so the computer must be on and signed in during an update window, or an
# administrator presses Update. The program is restarted during an update (the update needs
# about 2 to 10 minutes and the program is unavailable for under a minute of that), which is
# why it waits for an update window.
# On a Git clone (the development computer) it registers nothing.

param(
    # When each update window starts, 24-hour, for example 17:00,01:00,09:00; each lasts 3 hours.
    # One or several times (up to 6), separated by commas.
    [string[]]$Time = @("17:00", "01:00", "09:00"),
    [string]$Repo = "ItzVickyyy/Brgy.-Mayondon-LGU",
    [string]$Ref = "Production",
    # A test computer (never the barangay's) that follows "master" instead of "Production" (patch 440).
    # Without this switch any -Ref other than Production is refused. With it and no -Ref, -Ref is "master".
    [switch]$TestChannel,
    [string]$TaskName = "Mayondon Auto Update",
    [switch]$Unregister
)

$ErrorActionPreference = "Stop"

# Stopping the task does not always end the watcher's own PowerShell process (patch 419).
function Stop-Watcher {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    }
    $own = Join-Path $PSScriptRoot "update-watcher.ps1"
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($own) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Unregister) {
    Stop-Watcher
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed the scheduled task '$TaskName'. Automatic updates are off."
    } else {
        Write-Host "There is no scheduled task named '$TaskName'."
    }
    exit 0
}

# The times may arrive as "17:00,01:00,09:00" (quoted) or as a list (typed without quotes).
$times = @($Time | ForEach-Object { $_ -split "[,;\s]+" } | Where-Object { $_ } | Select-Object -Unique)
if ($times.Count -lt 1 -or $times.Count -gt 6) { throw "-Time needs 1 to 6 times like 17:00,01:00,09:00 (24-hour, HH:mm)." }
$normalised = @()
foreach ($t in $times) {
    try {
        $normalised += [datetime]::ParseExact($t, "HH:mm", [System.Globalization.CultureInfo]::InvariantCulture).ToString("HH:mm")
    } catch {
        throw "-Time must look like 17:00,01:00,09:00 (24-hour, HH:mm); '$t' does not."
    }
}
if ($Repo -notmatch "^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$") { throw "-Repo must look like owner/name." }
if ($TestChannel -and -not $PSBoundParameters.ContainsKey("Ref")) { $Ref = "master" }
if ($Ref -notmatch "^[A-Za-z0-9._/-]+$") { throw "-Ref may contain only letters, digits and . _ / -" }
if ($Ref -ne "Production" -and -not $TestChannel) {
    throw "-Ref '$Ref' would install versions nobody has approved. Only a TEST computer may do that: add -TestChannel (never on the barangay's computer). Without it only 'Production' is allowed."
}

$repoRoot = Split-Path -Parent $PSScriptRoot
if (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) {
    Write-Host "This folder is a Git clone (a development computer). Automatic update is only for installed copies, so no task was made."
    exit 0
}
$script = Join-Path $PSScriptRoot "update-watcher.ps1"
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "update-watcher.ps1 was not found next to this script." }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot "auto-update.ps1") -PathType Leaf)) { throw "auto-update.ps1 was not found next to this script." }

# Remembers the channel for Check-Mayondon (patch 440). Production is the normal one: no file.
$channelFile = Join-Path $repoRoot "backups\update-channel.json"
if ($Ref -eq "Production") {
    Remove-Item -LiteralPath $channelFile -Force -ErrorAction SilentlyContinue
} else {
    New-Item -ItemType Directory -Path (Split-Path -Parent $channelFile) -Force | Out-Null
    ([ordered]@{ ref = $Ref; test = $true; at = (Get-Date).ToString("o") } | ConvertTo-Json) | Set-Content -LiteralPath $channelFile -Encoding UTF8
    Write-Host "TEST CHANNEL: this computer will install every new version of '$Ref', unreviewed, and has no published image to download. Never use it for real work." -ForegroundColor Yellow
}

$userName = "$env:USERDOMAIN\$env:USERNAME"
$nightFrom = $normalised -join ","
$arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Repo `"$Repo`" -Ref `"$Ref`" -NightFrom `"$nightFrom`""
# Windows 11 (Windows Terminal as the default console) shows a window even with -WindowStyle Hidden,
# and closing that window ended the watcher (patch 418). "conhost.exe --headless" runs it without one.
$conhost = Join-Path $env:SystemRoot "System32\conhost.exe"
$action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless powershell.exe $arguments" -WorkingDirectory $repoRoot
# At sign-in, and every 5 minutes: a watcher that was closed or has crashed is started again.
# While one is running the extra starts are ignored (MultipleInstances IgnoreNew).
$trigger = @(
    (New-ScheduledTaskTrigger -AtLogOn -User $userName),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
# The watcher never ends on its own, so there is no time limit.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 5) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $userName -LogonType Interactive
# An older watcher that is still running keeps its old settings until it is stopped.
Stop-Watcher
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Force | Out-Null

Write-Host "Scheduled task '$TaskName' registered: starts when $userName signs in and keeps watching."
Write-Host "It runs without a window; if it stops it starts again within 5 minutes."
Write-Host "It installs the approved version of branch '$Ref' of $Repo only in the update windows (from $($normalised -join ', '); 3 hours each)."
Write-Host "An administrator can also press Update in the program (the notification bell) at any hour."
Write-Host "See what it would do now:  .\scripts\auto-update.ps1 -CheckOnly"
Write-Host "Start it now:              Start-ScheduledTask -TaskName `"$TaskName`""
Write-Host "Then read:                 $(Join-Path $repoRoot 'backups\update-watcher.log')"
Write-Host "Then read:                 $(Join-Path $repoRoot 'backups\last-autoupdate.json')"
