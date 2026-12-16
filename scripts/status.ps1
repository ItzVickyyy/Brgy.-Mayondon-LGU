# Plain-language health check. Double-click Check-Mayondon.cmd.
# Prints OK / WARNING / PROBLEM lines; changes nothing and never prints a secret.

$ErrorActionPreference = "Continue"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
$problems = 0; $warnings = 0

function Ok([string]$t) { Write-Host "  OK       $t" -ForegroundColor Green }
function Warn([string]$t) { $script:warnings++; Write-Host "  WARNING  $t" -ForegroundColor Yellow }
function Bad([string]$t) { $script:problems++; Write-Host "  PROBLEM  $t" -ForegroundColor Red }

# A time written by the update scripts ("o" format: local time with an offset). Windows PowerShell 5.1
# leaves it as text, PowerShell 7 turns it into a date: accept both. $null when it cannot be read.
function Get-StampTime($value) {
    if ($value -is [datetime]) { return $value.ToLocalTime() }
    $parsed = [datetimeoffset]::MinValue
    if ([datetimeoffset]::TryParse([string]$value, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$parsed)) { return $parsed.LocalDateTime }
    return $null
}
function Format-Age([datetime]$when) {
    $span = (Get-Date) - $when
    if ($span.TotalSeconds -lt 0) { $span = [timespan]::Zero }
    if ($span.TotalMinutes -lt 1) { return "$([int]$span.TotalSeconds) s ago" }
    if ($span.TotalHours -lt 1) { return "$([int]$span.TotalMinutes) min ago" }
    if ($span.TotalDays -lt 2) { return "$([int]$span.TotalHours) h ago" }
    return "$([int]$span.TotalDays) days ago"
}

Write-Host "Barangay Mayondon system check  ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))"
Write-Host ""

# Docker and containers
$dockerOk = $false
if (Get-Command docker -ErrorAction SilentlyContinue) {
    docker info *> $null
    $dockerOk = ($LASTEXITCODE -eq 0)
}
if (-not $dockerOk) {
    Bad "Docker Desktop is not running. Double-click Start-Mayondon.cmd, or open Docker Desktop and wait until it says it is running."
} else {
    Ok "Docker Desktop is running."
    # Without .env, Docker Compose prints a wall of "variable not set" errors: say it once, in plain words.
    $notInstalled = -not (Test-Path .env)
    if ($notInstalled) { Bad "The program is not installed yet (.env is missing). Double-click Install-Mayondon.cmd." }
    $backendId = if ($notInstalled) { "" } else { (docker compose -f compose.yml ps -q backend 2>$null | Out-String).Trim() }
    if ($notInstalled) {
        # nothing more to ask Docker Compose here
    } elseif (-not $backendId) {
        Bad "The program is not started. Double-click Start-Mayondon.cmd (or sign out of Windows and sign in again), then run this check again."
    } else {
        $health = (docker inspect --format "{{.State.Health.Status}}" $backendId 2>$null | Out-String).Trim()
        if ($health -eq "healthy") { Ok "The program is healthy." } else { Bad "The program is '$health' (not healthy). Run: docker compose -f compose.yml logs backend --tail 30" }
    }
    if (-not $notInstalled) {
        $dbId = (docker compose -f compose.yml ps -q db 2>$null | Out-String).Trim()
        if (-not $dbId) { Bad "The database container is not running." }
        $services = (docker compose -f compose.yml ps --services 2>$null | Out-String) -split "`r?`n" | Where-Object { $_ }
        $extra = $services | Where-Object { $_ -notin @("db", "backend", "caddy") }
        if ($extra) { Warn "Development services are running here: $($extra -join ', '). The real system should show only db, backend (and caddy with HTTPS)." }

        $log = (docker compose -f compose.yml logs backend --tail 500 2>&1 | Out-String)
        $line = ($log -split "`r?`n" | Where-Object { $_ -match "\[migrate\]" } | Select-Object -Last 1)
        if ($line -match "STOP") { Bad $line.Trim() } elseif ($line) { Ok $line.Trim() }
        else {
            # On a backend that has run for hours the [migrate] line has scrolled out of the log: ask the database.
            $cur = (docker compose -f compose.yml exec -T backend alembic current 2>&1 | Out-String)
            $rev = ($cur -split "`r?`n" | Where-Object { $_ -match "^[0-9a-f]{12}\b" } | Select-Object -Last 1)
            if ($rev -match "\(head\)") { Ok "Database is up to date ($(($rev.Trim() -split ' ')[0]))." }
            elseif ($rev) { Warn "The database is at revision $(($rev.Trim() -split ' ')[0]), which is not the newest the program knows. Restart the program (Start-Mayondon.cmd) and check again." }
        }
    }
}

# Web answer
try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 "http://localhost:8000/api/v1/utils/health-check/"
    if ($r.StatusCode -eq 200) { Ok "http://localhost:8000 answers." }
} catch {
    $envText = if (Test-Path .env) { Get-Content .env -Raw } else { "" }
    if ($envText -match "(?m)^APP_BIND=127\.0\.0\.1") { Warn "Port 8000 did not answer (expected only if it is bound to this computer; try the https address)." }
    else { Bad "http://localhost:8000 does not answer." }
}

# Settings
if (-not (Test-Path .env)) { if ($dockerOk) { } else { Bad ".env is missing." } } else {
    $envText = Get-Content .env -Raw
    if ($envText -match "(?m)^COMPOSE_FILE=compose\.yml\s*$") { Ok "Development files are switched off (COMPOSE_FILE)." } else { Bad "COMPOSE_FILE=compose.yml is missing from .env: a plain 'docker compose up' would start Adminer and development mode." }
    if ($envText -match "(?m)^(SECRET_KEY|POSTGRES_PASSWORD|FIRST_SUPERUSER_PASSWORD)=replace-with") { Bad "A sample secret is still in .env." }
    if ($envText -match "(?m)^\s*(FASTAPI_ENV|ENABLE_DEV_ROUTES)=\S") { Bad "Development mode is switched on in .env." }
    if ($envText -match "(?m)^BACKUP_REQUIRE_ENCRYPTION=true\s*$") { Ok "Backups must be encrypted." } else { Warn "BACKUP_REQUIRE_ENCRYPTION is not true." }
}

# Backups
$backups = Join-Path $repoRoot "backups"
if (Test-Path (Join-Path $backups "backup-private.pem")) { Warn "backup-private.pem is on this computer. Copy ONLY that file to the USB drive and delete it here. Leave backup-public.pem in the backups folder: the program needs it to make backups." }
if (-not (Test-Path (Join-Path $backups "backup-public.pem"))) {
    $encRequired = (Test-Path .env) -and ((Get-Content .env -Raw) -match "(?m)^BACKUP_REQUIRE_ENCRYPTION=true\s*$")
    if ($encRequired) { Bad "backup-public.pem is missing from the backups folder, so every backup is being REFUSED. Put it back (copy it from the USB drive) or make a new key." }
    else { Warn "No backup key yet (backups would be unencrypted)." }
}
$newest = Get-ChildItem -LiteralPath $backups -Filter "mayondon-db-*" -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '\.dump(\.enc)?$' } | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $newest) { Bad "There is no backup file yet." } else {
    $age = (Get-Date) - $newest.LastWriteTime
    if ($age.TotalHours -le 36) { Ok "Newest backup: $($newest.Name) ($([int]$age.TotalHours) hours old)." } else { Bad "Newest backup is $([int]$age.TotalDays) days old." }
}
$lastRun = Join-Path $backups "last-run.json"
if (Test-Path $lastRun) {
    $j = Get-Content $lastRun -Raw | ConvertFrom-Json
    if ($j.ok) { Ok "Last scheduled backup worked ($($j.finished_at))." } else { Bad "Last scheduled backup FAILED: $($j.message)" }
}
foreach ($name in @("Mayondon Database Backup", "Mayondon Start at Sign-in")) {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Ok "Scheduled task '$name' exists." } else { Warn "Scheduled task '$name' is missing." }
}

# Automatic update (installed copies only; a Git clone is a development computer)
if (-not (Test-Path (Join-Path $repoRoot ".git"))) {
    if (Get-ScheduledTask -TaskName "Mayondon Auto Update" -ErrorAction SilentlyContinue) { Ok "Scheduled task 'Mayondon Auto Update' exists." }
    else { Warn "Scheduled task 'Mayondon Auto Update' is missing, so updates are not installed by themselves. Run: powershell -ExecutionPolicy Bypass -File .\scripts\register-update-task.ps1" }
    # AnyDesk support window (Barangay Main PC only; patch 499).
    if ($env:COMPUTERNAME -eq "DESKTOP-IRA61EU") {
        if (Test-Path -LiteralPath (Join-Path $backups "anydesk.off")) {
            Ok "AnyDesk support window is switched off (backups\anydesk.off)."
        } else {
            $anyDeskTasks = @("Mayondon AnyDesk Open", "Mayondon AnyDesk Watch", "Mayondon AnyDesk Close")
            $anyDeskMissing = @($anyDeskTasks | Where-Object { -not (Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue) })
            if ($anyDeskMissing.Count -gt 0) {
                Warn "AnyDesk support window is incomplete; missing: $($anyDeskMissing -join ', '). It registers at the next update, or run: powershell -ExecutionPolicy Bypass -File .\scripts\register-anydesk-task.ps1"
            } else {
                $watchTrigger = (Get-ScheduledTask -TaskName "Mayondon AnyDesk Watch").Triggers | Select-Object -First 1
                if ($watchTrigger -and [string]$watchTrigger.Repetition.Interval -eq "PT5M") { Ok "AnyDesk support window: 3 tasks, reopens every 5 minutes 1:15-5:00 AM." }
                else { Warn "AnyDesk watch task has no 5-minute repeat. Run: powershell -ExecutionPolicy Bypass -File .\scripts\register-anydesk-task.ps1" }
            }
        }
    }
    # Update watcher and last look at GitHub (patch 414). The watcher (task "Mayondon Auto Update") rewrites
    # backups\update-watcher.json every ~20 seconds and, every 15 minutes, runs a check that rewrites
    # backups\update-state.json. When GitHub cannot be reached, or Docker is stopped, a check changes
    # NOTHING, so the time in update-state.json is the last time GitHub really answered. Without a
    # watcher nothing installs by itself and the Update button never shows, while every other line
    # here can still say OK: these lines make a dead watcher visible.
    # Test channel (patch 440): written by register-update-task.ps1 -TestChannel; absent on a normal computer.
    $channelFile = Join-Path $backups "update-channel.json"
    if (Test-Path -LiteralPath $channelFile) {
        try {
            $channel = Get-Content -LiteralPath $channelFile -Raw | ConvertFrom-Json
            if ([string]$channel.ref -and [string]$channel.ref -ne "Production") {
                Warn "TEST channel: this computer takes every new version of GitHub branch '$($channel.ref)', unreviewed. It must never be the barangay's computer. Back to normal: register-update-task.ps1"
            }
        } catch { }
    }
    $watcherFile = Join-Path $backups "update-watcher.json"
    $stateFile = Join-Path $backups "update-state.json"
    $alive = $null; $nightFromText = ""
    if (Test-Path -LiteralPath $watcherFile) {
        try {
            $hb = Get-Content -LiteralPath $watcherFile -Raw | ConvertFrom-Json
            $alive = Get-StampTime $hb.alive_at
            $nightFromText = [string]$hb.night_from
        } catch { }
    }
    $upState = $null; $checkedAt = $null
    if (Test-Path -LiteralPath $stateFile) {
        try {
            $upState = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
            $checkedAt = Get-StampTime $upState.checked_at
        } catch { $upState = $null }
    }
    $stateName = if ($upState) { [string]$upState.state } else { "" }
    # An install blocks the watcher for several minutes (the build takes about 9), so it writes no
    # heartbeat then; the program itself allows 45 minutes for "updating" (core/update_state.py).
    $installing = ($stateName -eq "updating") -and $checkedAt -and (((Get-Date) - $checkedAt).TotalMinutes -le 45)
    $heartbeatMinutes = if ($alive) { [math]::Max(0, ((Get-Date) - $alive).TotalMinutes) } else { [double]::PositiveInfinity }
    if ($heartbeatMinutes -le 3) {
        Ok "Update watcher is running (heartbeat $(Format-Age $alive))."
    } elseif ($installing) {
        Ok "Update watcher is busy installing an update (last heartbeat $(Format-Age $alive))."
    } elseif ($heartbeatMinutes -le 15) {
        Warn "Update watcher: last heartbeat $(Format-Age $alive). That is normal while it waits for the program to start or finishes a look at GitHub; run this check again in a few minutes."
    } else {
        $since = if ($alive) { "its last heartbeat was $(Format-Age $alive), $($alive.ToString('yyyy-MM-dd HH:mm'))" } else { "it has never written a heartbeat here" }
        $task = Get-ScheduledTask -TaskName "Mayondon Auto Update" -ErrorAction SilentlyContinue
        $fix = ""
        if ($task -and "$($task.State)" -eq "Running") { $fix = " The task says it is Running but it writes nothing: tell the developers, do not start a second copy." }
        elseif ($task) { $fix = " The task is $($task.State). Start it with: Start-ScheduledTask -TaskName 'Mayondon Auto Update' (it also starts when this Windows user signs in)." }
        Warn "Update watcher is NOT running ($since), so nothing is installed by itself, the 'new version' notice is not renewed and the Update button is hidden.$fix"
    }
    if (-not $checkedAt) {
        Warn "No look at GitHub is recorded yet (backups\update-state.json is missing or unreadable). Normal in the first minutes after the watcher starts; if it stays, GitHub cannot be reached or the program is not healthy (see backups\update-watcher.log)."
    } else {
        $checkMinutes = [math]::Max(0, ((Get-Date) - $checkedAt).TotalMinutes)
        $stateWords = switch ($stateName) {
            "up_to_date" { "up to date" }
            "available" { "a newer version is ready" }
            "updating" { "an update started" }
            "failed" { "the last attempt FAILED" }
            default { "state unknown" }
        }
        $versions = ""
        $haveInstalled = [string]$upState.installed; $haveTarget = [string]$upState.target
        if ($haveInstalled -match "^[0-9a-f]{7}$" -and $haveTarget -match "^[0-9a-f]{7}$" -and $haveInstalled -ne $haveTarget) { $versions = " (installed $haveInstalled, approved $haveTarget)" }
        elseif ($haveTarget -match "^[0-9a-f]{7}$") { $versions = " (version $haveTarget)" }
        $lookText = "Last look at GitHub: $(Format-Age $checkedAt) ($($checkedAt.ToString('yyyy-MM-dd HH:mm'))), $stateWords$versions."
        if ($stateName -eq "updating" -and $checkMinutes -gt 45) {
            Bad "$lookText It never reported back (an update normally takes under 15 minutes), so the program may have stopped half way. Do not retry blindly; read backups\auto-update.log and tell the developers."
        } elseif ($checkMinutes -gt 45) {
            Warn "$lookText That is old: the watcher looks every 15 minutes, so GitHub could not be reached, Docker or the program was not running, or the watcher is stopped. See backups\update-watcher.log."
        } elseif ($stateName -eq "failed") {
            Bad "$lookText $([string]$upState.message)"
        } elseif ($stateName -eq "available" -and $nightFromText) {
            Ok "$lookText It installs at the update times ($($nightFromText -replace ',', ', ')), or when an administrator presses Update in the program."
        } else {
            Ok $lookText
        }
    }
    # GitHub would not let the updater in (patch 429): written by auto-update.ps1 into
    # backups\update-github-block.json, removed again by the next look that GitHub answers.
    $blockFile = Join-Path $backups "update-github-block.json"
    if (Test-Path -LiteralPath $blockFile) {
        try {
            $blk = Get-Content -LiteralPath $blockFile -Raw | ConvertFrom-Json
            $blockKind = [string]$blk.kind
            $blockUntil = Get-StampTime $blk.until
            $blockAt = Get-StampTime $blk.at
            $when = if ($blockAt) { " ($(Format-Age $blockAt))" } else { "" }
            if ($blockKind -eq "backoff") {
                if ($blockUntil -and $blockUntil -gt (Get-Date)) { Warn "GitHub access is paused until $($blockUntil.ToString('HH:mm'))${when}: $([string]$blk.message)" }
            } elseif ($blockKind -eq "token_refused") {
                Warn "Update token${when}: $([string]$blk.message)"
            } else {
                Bad "GitHub did not let the updater in${when}: $([string]$blk.message)"
            }
        } catch { }
    }
    # The optional update token (patch 429): only needed once the repository is private. The token itself
    # is never read here; the expiry day is in backups\update-token-info.json.
    $tokenDir = if ($env:MAYONDON_TOKEN_DIR) { $env:MAYONDON_TOKEN_DIR } elseif ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "Mayondon-LGU" } else { "" }
    $haveToken = $tokenDir -and (Test-Path -LiteralPath (Join-Path $tokenDir "update-token.dat"))
    $tokenInfoFile = Join-Path $backups "update-token-info.json"
    $tokenExpires = $null
    if (Test-Path -LiteralPath $tokenInfoFile) {
        try {
            $day = [string](Get-Content -LiteralPath $tokenInfoFile -Raw | ConvertFrom-Json).expires
            $tokenExpires = [datetime]::ParseExact($day, "yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture)
        } catch { }
    }
    if (-not $haveToken -and -not (Test-Path -LiteralPath $tokenInfoFile)) {
        Ok "Update token: none set (only needed once the repository is private)."
    } elseif (-not $haveToken) {
        Warn "Update token: an expiry note exists but this Windows user ($env:USERNAME) has no token file. The token is kept per Windows user: run this check as the user that runs the update task, or store the token again with scripts\set-update-token.ps1."
    } elseif (-not $tokenExpires) {
        Warn "Update token: set, but no expiry day is recorded. Run scripts\set-update-token.ps1 -Expires yyyy-MM-dd again so the end of the token is not a surprise."
    } else {
        $daysLeft = [math]::Floor(($tokenExpires.AddDays(1) - (Get-Date)).TotalDays)
        $dayText = $tokenExpires.ToString("yyyy-MM-dd")
        if ($daysLeft -lt 0) { Bad "Update token: it EXPIRED on $dayText. Make a new read-only token on GitHub and store it with scripts\set-update-token.ps1 (updates keep working only while the repository is public)." }
        elseif ($daysLeft -le 30) { Warn "Update token: set, expires on $dayText ($daysLeft days left). Make a new read-only token and store it with scripts\set-update-token.ps1." }
        else { Ok "Update token: set, expires on $dayText ($daysLeft days left)." }
    }
    # The package token and where the last update got the program (patch 431).
    $packageFile = $tokenDir -and (Test-Path -LiteralPath (Join-Path $tokenDir "package-token.dat"))
    $packageInfo = Join-Path $backups "package-token-info.json"
    if (-not $packageFile -and -not (Test-Path -LiteralPath $packageInfo)) {
        Ok "Package token: none set (updates build the program on this computer)."
    } elseif (-not $packageFile) {
        Warn "Package token: an expiry note exists but this Windows user ($env:USERNAME) has no token file. Run this check as the user that runs the update task, or store it again with scripts\set-update-token.ps1 -Package."
    } else {
        $packageDay = $null
        try { $packageDay = [datetime]::ParseExact([string](Get-Content -LiteralPath $packageInfo -Raw | ConvertFrom-Json).expires, "yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture) } catch { }
        if (-not $packageDay) {
            Warn "Package token: set, but no expiry day is recorded. Run scripts\set-update-token.ps1 -Package -Expires yyyy-MM-dd again."
        } else {
            $packageLeft = [math]::Floor(($packageDay.AddDays(1) - (Get-Date)).TotalDays)
            $packageText = $packageDay.ToString("yyyy-MM-dd")
            if ($packageLeft -lt 0) { Bad "Package token: it EXPIRED on $packageText. Updates still work but build on this computer. Store a new one with scripts\set-update-token.ps1 -Package." }
            elseif ($packageLeft -le 30) { Warn "Package token: set, expires on $packageText ($packageLeft days left). Store a new one with scripts\set-update-token.ps1 -Package." }
            else { Ok "Package token: set, expires on $packageText ($packageLeft days left)." }
        }
    }
    $imageNote = Join-Path $backups "last-image.json"
    if (Test-Path -LiteralPath $imageNote) {
        try {
            $img = Get-Content -LiteralPath $imageNote -Raw | ConvertFrom-Json
            if ([string]$img.result -eq "pulled") { Ok "Last update: the program image was downloaded." }
            elseif ([string]$img.reason) { Warn "Last update: the program was built on this computer because $([string]$img.reason)." }
            else { Ok "Last update: the program was built on this computer (no package token)." }
        } catch { }
    }
    # Installed version (patch 413). The files on disk, not proof of what is running: the footer
    # "Version" link in the program shows the commit the running program was built from.
    # Same order as auto-update.ps1: .installed-commit (written after a healthy update), else the
    # commit Git wrote into frontend\build-info.json when the release archive was made.
    $markerCommit = ""
    $markerFile = Join-Path $repoRoot ".installed-commit"
    if (Test-Path -LiteralPath $markerFile) {
        $text = (Get-Content -LiteralPath $markerFile -Raw -ErrorAction SilentlyContinue)
        if ($text) { $text = $text.Trim(); if ($text -match "^[0-9a-f]{40}$") { $markerCommit = $text } }
    }
    $infoCommit = ""; $infoDay = ""
    $infoFile = Join-Path $repoRoot "frontend\build-info.json"
    if (Test-Path -LiteralPath $infoFile) {
        try {
            $info = Get-Content -LiteralPath $infoFile -Raw | ConvertFrom-Json
            if ([string]$info.full -match "^[0-9a-f]{40}$") { $infoCommit = [string]$info.full }
            if ([string]$info.released -match "^\d{4}-\d{2}-\d{2}$") { $infoDay = [string]$info.released }
        } catch { }
    }
    $installedFull = if ($markerCommit) { $markerCommit } else { $infoCommit }
    $installedShort = if ($installedFull) { $installedFull.Substring(0, 7) } else { "" }
    if (-not $installedFull) {
        Warn "Cannot tell which version is installed (no .installed-commit and no commit in frontend\build-info.json). Open the program, footer, Version, to see the commit it was built from."
    } else {
        $day = if ($infoDay -and $installedFull -eq $infoCommit) { ", saved $infoDay" } else { "" }
        # Patch 435: the release number, only when releases.json on disk belongs to the installed commit.
        if ($installedFull -eq $infoCommit) {
            try {
                $number = [string]@((Get-Content -LiteralPath (Join-Path $repoRoot "frontend\src\config\releases.json") -Raw -ErrorAction Stop | ConvertFrom-Json).releases)[0].version
                if ($number -match "^\d+\.\d+\.\d+$") { $day = ", release $number$day" }
            } catch { }
        }
        $source = if ($markerCommit) { ".installed-commit" } else { "frontend\build-info.json" }
        Ok "Installed files: version $installedShort$day (from $source). The program's footer, Version, shows what is running."
        if ($markerCommit -and $infoCommit -and $markerCommit -ne $infoCommit) {
            Warn "The files say version $($infoCommit.Substring(0, 7)) but the last healthy update was ${installedShort}: an update may have stopped half way. Do not retry blindly; tell the developers."
        }
    }
    $autoFile = Join-Path $backups "last-autoupdate.json"
    if (Test-Path $autoFile) {
        $a = Get-Content $autoFile -Raw | ConvertFrom-Json
        # The result is a record of the last run, not a live reading: say so when it names another version.
        $older = ""
        if ($installedShort -and ([string]$a.message) -match "Version ([0-9a-f]{7}) is installed" -and $Matches[1] -ne $installedShort) {
            $older = " (an older result: it names version $($Matches[1]), the files are $installedShort; it is renewed at the next check)"
        }
        if ($a.ok) { Ok "Automatic update ($($a.finished_at)): $($a.message)$older" } else { Bad "Automatic update needs attention ($($a.finished_at)): $($a.message)$older" }
    }
}

# Network profile: by default the firewall rule opens the program on Private networks only
try {
    $publicNet = @(Get-NetConnectionProfile -ErrorAction Stop | Where-Object {
        $_.NetworkCategory -eq "Public" -and $_.IPv4Connectivity -notin @("Disconnected", "NoTraffic") -and
        $_.InterfaceAlias -notmatch "vEthernet|WSL|Docker|VirtualBox|VMware|Hyper-V|Loopback" })
    if ($publicNet.Count -gt 0) {
        $webRules = @(Get-NetFirewallRule -DisplayName "Mayondon web *" -ErrorAction SilentlyContinue | Where-Object { "$($_.Enabled)" -eq "True" })
        $coversPublic = @($webRules | Where-Object { "$($_.Profile)" -match "Any|Public|All" }).Count -gt 0
        if (-not $coversPublic) {
            Warn "Windows treats the network '$($publicNet[0].Name)' as Public and the firewall rule covers Private networks only, so other office computers cannot open the program. Fix it in a window opened with 'Run as administrator' (without it Windows answers 'Access is denied'): either set the network to Private (Settings > Network > the network > Network profile type), or run: powershell -ExecutionPolicy Bypass -File .\scripts\open-firewall.ps1 -AllNetworks (allows only computers on the same local network)."
        }
    }
} catch { }

# Disk
try {
    $drive = Get-PSDrive -Name ($repoRoot.Substring(0, 1)) -ErrorAction Stop
    $freeGb = [math]::Round($drive.Free / 1GB, 1)
    if ($freeGb -lt 5) { Bad "Only $freeGb GB free on the disk." } elseif ($freeGb -lt 20) { Warn "$freeGb GB free on the disk." } else { Ok "$freeGb GB free on the disk." }
} catch { }

Write-Host ""
if ($problems -gt 0) { Write-Host "RESULT: $problems problem(s), $warnings warning(s). Tell the developers what is written above." -ForegroundColor Red }
elseif ($warnings -gt 0) { Write-Host "RESULT: working, with $warnings warning(s)." -ForegroundColor Yellow }
else { Write-Host "RESULT: everything is fine." -ForegroundColor Green }
