# Update the system to a newer version. Double-click Update-Mayondon.cmd.
#
# Two ways to get the new version:
#   (default)         the project folder is a Git clone: it runs "git pull" (needs internet)
#   -From <folder>    a newer copy of the project folder, for example from a USB drive
#                     (no internet needed for the copy; the first build after a
#                     change of libraries still needs it)
# Your .env, the backups folder and the database are never touched by the copy.
# After the copy, prune-release.ps1 removes files the new version no longer has (installed copies only).
#
# The published image (patch 431): an installed copy that has a package token (set-update-token.ps1 -Package)
# downloads the program GitHub already built for the new commit instead of building it. Without a token, or if
# the download fails for any reason, it builds here as before.
#
# Order (patch 428): new code -> safety backup STARTS and the build (or download) runs while it works -> the
# restart waits until the backup has finished and succeeded (a failed backup means the program is
# never restarted and the built image is not left as "latest") -> restart -> wait until healthy.
# The backup runs inside the old, still running program, so the build does not disturb it.
# The program itself saves one more safety copy before it changes the database
# (mayondon-premigrate-*.dump in backups\).
# If a manual update of an installed copy (-From) does not start, it takes the database change back where
# nothing can be lost (app.rollback_cli) and puts the previous program back (patch 437). Otherwise, and when
# auto-update.ps1 runs it (that script does its own undo), it prints the exact way back.

param(
    [string]$From,
    # How long to wait for GitHub to finish building the image, if it is not there yet (auto-update.ps1 passes
    # what is left of 10 minutes after the update started). 0 = do not wait.
    [double]$ImageWaitMinutes = 0,
    [string]$Image = "ghcr.io/itzvickyyy/mayondon-backend"
)

$ErrorActionPreference = "Stop"
$script:calledByAuto = $PSBoundParameters.ContainsKey("ImageWaitMinutes")
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

# Step times (patch 427): "[timing] <step>: <seconds> s" after each step and "[timing] total" at the end, so
# backups\auto-update.log shows where the minutes go. Keep the line format: scripts/test-auto-update.sh reads it.
$script:timeStart = Get-Date
$script:timeMark = $script:timeStart
function Format-Seconds([datetime]$since) { return ([math]::Round(((Get-Date) - $since).TotalSeconds, 1)).ToString("0.0", [Globalization.CultureInfo]::InvariantCulture) }
function Write-Timing([string]$name) {
    Write-Host ("[timing] {0}: {1} s" -f $name, (Format-Seconds $script:timeMark))
    $script:timeMark = Get-Date
}
function Write-TimingTotal { Write-Host ("[timing] total: {0} s" -f (Format-Seconds $script:timeStart)) }

function Step([string]$text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Stop-Here([string]$text) { Complete-Backup | Out-Null; Write-Timing "stopped after"; Write-TimingTotal; Write-Host ""; Write-Host "STOPPED: $text" -ForegroundColor Red; exit 1 }

# Native programs write progress to stderr; with $ErrorActionPreference = "Stop"
# PowerShell 5.1 would treat that as an error as soon as the output is redirected.
function Invoke-Quiet([scriptblock]$block) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { & $block } finally { $ErrorActionPreference = $old }
}

# The safety backup in its own process, so the build can run meanwhile (patch 428). Its output goes to two
# temporary files and is printed when it ends, so it reaches backups\auto-update.log. If the process cannot
# be started, the backup runs here and now, the old way.
$script:backupProc = $null
$script:backupCode = $null
$script:backupFiles = @()
$script:backupStarted = Get-Date
function Start-Backup {
    $backupScript = Join-Path $PSScriptRoot "scheduled-backup.ps1"
    try {
        $out = [IO.Path]::GetTempFileName(); $err = [IO.Path]::GetTempFileName()
        $script:backupFiles = @($out, $err)
        $script:backupStarted = Get-Date
        $hostPath = (Get-Process -Id $PID).Path
        $script:backupProc = Start-Process -FilePath $hostPath -PassThru -NoNewWindow `
            -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$backupScript`"" `
            -RedirectStandardOutput $out -RedirectStandardError $err
        $null = $script:backupProc.Handle   # keeps the exit code readable in Windows PowerShell 5.1
    } catch {
        Write-Warning "Could not start the backup beside the build ($($_.Exception.Message)); running it first instead."
        $script:backupProc = $null
        & $backupScript
        $script:backupCode = $LASTEXITCODE
        Write-Timing "backup"
    }
}
# Waits for the backup, prints what it said and how long it ran, and returns its exit code (null if none was started).
function Complete-Backup {
    if ($null -ne $script:backupCode -or -not $script:backupProc) { return $script:backupCode }
    $waitFrom = Get-Date
    $script:backupProc.WaitForExit()
    $script:backupCode = [int]$script:backupProc.ExitCode
    foreach ($file in $script:backupFiles) {
        try { Get-Content -LiteralPath $file | ForEach-Object { Write-Host $_ }; Remove-Item -LiteralPath $file -Force } catch { }
    }
    # The process's own start and exit times; if the system does not give them, the time since it was started.
    try { $ranSeconds = ($script:backupProc.ExitTime - $script:backupProc.StartTime).TotalSeconds }
    catch { $ranSeconds = ((Get-Date) - $script:backupStarted).TotalSeconds }
    $ran = ([math]::Round([double]$ranSeconds, 1)).ToString("0.0", [Globalization.CultureInfo]::InvariantCulture)
    Write-Host ("[timing] backup: {0} s" -f $ran)
    Write-Host ("[timing] backup wait: {0} s" -f (Format-Seconds $waitFrom))
    $script:timeMark = Get-Date
    return $script:backupCode
}

# The published image (patch 431). Writes what happened to backups\last-image.json (Check-Mayondon shows it).
function Write-ImageNote([string]$result, [string]$commit, [string]$reason) {
    try {
        $dir = Join-Path $repoRoot "backups"
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        ([ordered]@{ at = (Get-Date).ToString("o"); result = $result; commit = $commit; reason = $reason } | ConvertTo-Json) |
            Set-Content -LiteralPath (Join-Path $dir "last-image.json") -Encoding UTF8
    } catch { }
}
# One "docker pull" in its own process with a time limit (patch 438). A stalled download is ended and reported
# as TimedOut; Docker's engine may finish the download by itself, which only helps a later try.
function Invoke-LimitedPull([string[]]$cli, [string]$ref, [TimeSpan]$limit) {
    $out = [IO.Path]::GetTempFileName(); $err = [IO.Path]::GetTempFileName()
    try {
        $argText = (@($cli) + @("pull", $ref) | ForEach-Object { if ("$_" -match "\s") { "`"$_`"" } else { "$_" } }) -join " "
        $proc = Start-Process -FilePath "docker" -ArgumentList $argText -PassThru -NoNewWindow `
            -RedirectStandardOutput $out -RedirectStandardError $err
        $null = $proc.Handle   # keeps the exit code readable in Windows PowerShell 5.1
        if (-not $proc.WaitForExit([int][math]::Max(1000, $limit.TotalMilliseconds))) {
            try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
            return [pscustomobject]@{ TimedOut = $true; Code = 1; Said = "" }
        }
        $proc.WaitForExit()
        $said = ((Get-Content -LiteralPath $out, $err -ErrorAction SilentlyContinue) | ForEach-Object { "$_" }) -join "`n"
        return [pscustomobject]@{ TimedOut = $false; Code = [int]$proc.ExitCode; Said = $said }
    } finally {
        Remove-Item -LiteralPath $out, $err -Force -ErrorAction SilentlyContinue
    }
}
# Downloads the image of exactly $commit and makes it backend:latest. Returns "" when that was done, else why
# not (the caller then builds here). The token goes to "docker login" on standard input only, into a temporary
# Docker settings folder that is signed out and deleted afterwards; it is never printed.
function Get-PublishedImage([string]$commit, [string]$token) {
    $ref = "${Image}:$commit"
    $settings = Join-Path ([IO.Path]::GetTempPath()) ("mayondon-docker-" + [guid]::NewGuid().ToString("N"))
    $cli = @("--config", $settings)
    try {
        New-Item -ItemType Directory -Path $settings -Force | Out-Null
        # An empty settings folder forgets which Docker engine is in use, so name it.
        $engine = (Invoke-Quiet { docker context inspect --format "{{.Endpoints.docker.Host}}" 2>$null } | Out-String).Trim()
        if ($engine -match "^(npipe|unix|tcp)://\S+$") { $cli += @("--host", $engine) }
        Invoke-Quiet { $token | & docker @cli login ghcr.io --username mayondon-updater --password-stdin 2>&1 | Out-Null }
        if ($LASTEXITCODE -ne 0) { return "signing in to the image registry failed (package token expired or refused, or no internet)" }
        $factor = 1.0
        if ($env:MAYONDON_WAIT_FACTOR -match "^[0-9.]+$") { $factor = [double]$env:MAYONDON_WAIT_FACTOR }
        $until = (Get-Date).AddMinutes($ImageWaitMinutes * $factor)
        # Patch 438: one download may take at most 10 minutes; after that the update builds here instead.
        $pullLimit = [TimeSpan]::FromMinutes(10 * $factor)
        $told = $false
        while ($true) {
            $pull = Invoke-LimitedPull $cli $ref $pullLimit
            if ($pull.TimedOut) { return "the download did not finish within $([math]::Round($pullLimit.TotalMinutes / $factor)) minutes (stalled or too slow)" }
            $said = $pull.Said
            if ($pull.Code -eq 0) { break }
            $last = [string](($said -split "`r?`n" | Where-Object { $_.Trim() }) | Select-Object -Last 1)
            # Only "there is no such image (yet)" is worth waiting for.
            if ($said -notmatch "manifest unknown|: not found|manifest for \S+ not found") { return "the download failed: $last" }
            if ((Get-Date) -ge $until) { return "GitHub has no image for this version (still building, or its build failed)" }
            if (-not $told) { Write-Host "GitHub has not finished building this version yet; waiting (the program keeps running)."; $told = $true }
            Start-Sleep -Milliseconds ([int](20000 * $factor))
        }
        # The image must say it was built from this very commit.
        $revision = ""
        try {
            $json = (Invoke-Quiet { docker image inspect $ref --format "{{json .Config.Labels}}" 2>$null } | Out-String).Trim()
            $revision = [string](($json | ConvertFrom-Json)."org.opencontainers.image.revision")
        } catch { }
        if ($revision -ne $commit) {
            Invoke-Quiet { docker rmi $ref *> $null }
            return "the downloaded image is not labelled with this version"
        }
        Invoke-Quiet { docker tag $ref backend:latest }
        if ($LASTEXITCODE -ne 0) { return "the downloaded image could not be named backend:latest" }
        # Keep only backend:latest as its name, so old versions can be pruned.
        Invoke-Quiet { docker rmi $ref *> $null }
        return ""
    } catch {
        return "the download failed: $($_.Exception.Message)"
    } finally {
        Invoke-Quiet { & docker @cli logout ghcr.io 2>&1 | Out-Null }
        Remove-Item -LiteralPath $settings -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot ".env"))) { Stop-Here "No .env here. This is not an installed system (run Install-Mayondon.cmd)." }
Invoke-Quiet { docker info *> $null }
if ($LASTEXITCODE -ne 0) { Stop-Here "Docker Desktop is not running. Open it, wait until it is running, then run the update again." }

$oldCommit = $null
if (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) {
    $oldCommit = (Invoke-Quiet { git rev-parse HEAD 2>$null } | Out-String).Trim()
}

# --------------------------------------------------------- 1. new code
Step "1/5  Getting the new version"
# An installed copy (no Git) knows its version from .installed-commit, else from frontend\build-info.json.
# The copy below replaces build-info.json before the build, so a build that fails half way would leave
# the NEW commit in it while the OLD program still runs, and auto-update.ps1 would report "up to date"
# (patch 404). So fix the old commit now and write the new one only after a healthy update.
$markerFile = Join-Path $repoRoot ".installed-commit"
function Get-BuildCommit {
    $infoFile = Join-Path $repoRoot "frontend\build-info.json"
    if (Test-Path -LiteralPath $infoFile) {
        try {
            $full = [string]((Get-Content -LiteralPath $infoFile -Raw | ConvertFrom-Json).full)
            if ($full -match "^[0-9a-f]{40}$") { return $full }
        } catch { }
    }
    return ""
}
if ($From -and -not $oldCommit -and -not (Test-Path -LiteralPath $markerFile)) {
    $before = Get-BuildCommit
    if ($before) { try { Set-Content -LiteralPath $markerFile -Value $before -Encoding ASCII } catch { } }
}
if ($From) {
    $source = (Resolve-Path -LiteralPath $From).ProviderPath
    if (-not (Test-Path -LiteralPath (Join-Path $source "compose.yml"))) { Stop-Here "'$source' is not a project folder (no compose.yml)." }
    & robocopy $source $repoRoot /E /XD backups .git node_modules .venv /XF .env ".env.*" /NFL /NDL /NJH /NJS /NP | Out-Null
    # robocopy: 0 to 7 means success.
    if ($LASTEXITCODE -ge 8) { Stop-Here "Copying the new files failed (robocopy code $LASTEXITCODE). Nothing was built." }
    Write-Host "New files copied from $source."
    # Take away what older versions left behind (tests, CI files, development Compose files...).
    # Not on a Git clone; a failure here is only a warning (decision 70).
    if (-not $oldCommit) {
        try { & (Join-Path $PSScriptRoot "prune-release.ps1") -Source $source -Root $repoRoot }
        catch { Write-Warning "Clean-up of old files skipped: $($_.Exception.Message)" }
    }
} else {
    if (-not $oldCommit) { Stop-Here "This folder is not a Git clone. Use:  Update-Mayondon.cmd -From <folder with the new version>" }
    & git pull --ff-only
    if ($LASTEXITCODE -ne 0) { Stop-Here "git pull failed (no internet, or local changes in the folder). Nothing was built." }
}
$newCommit = if ($oldCommit) { (Invoke-Quiet { git rev-parse HEAD 2>$null } | Out-String).Trim() } else { $null }
if ($oldCommit -and $oldCommit -eq $newCommit -and -not $From) {
    Write-Host "Already up to date. Nothing to do." -ForegroundColor Green
    exit 0
}

# The key that locks health conditions in the database (patch 213). Added once, never changed.
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot "ensure-data-key.ps1")) {
    try { & (Join-Path $PSScriptRoot "ensure-data-key.ps1") }
    catch { Write-Warning "Could not add DATA_ENCRYPTION_KEY to .env: $($_.Exception.Message)" }
}
Write-Timing "copy"

# ------------------------------------------------------------ 2. backup
Step "2/5  Safety backup (starts now and works while the new version is built)"
# Patch 428: the backup runs inside the old, still running program, so the build does not disturb it. The
# restart below waits for it. Before this patch the files were copied only after a good backup; now a failed
# backup leaves the new files in place, but the program is not restarted and the built image is taken back.
Start-Backup

# ---------------------------------------------- 3. keep the old image
Step "3/5  Getting the new program ready (it keeps running until this is done)"
# The program that runs now is kept as backend:previous, but only when it is healthy:
# if a failed update is run again, "latest" is the bad one and must not replace the
# last good copy (decision 75). The way back below uses it and needs no internet.
$runningId = (Invoke-Quiet { docker compose -f compose.yml ps -q backend 2>$null } | Out-String).Trim()
$runningHealth = if ($runningId) { (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $runningId 2>$null } | Out-String).Trim() } else { "" }
if ($runningHealth -eq "healthy") {
    Invoke-Quiet { docker image inspect backend:latest *> $null }
    if ($LASTEXITCODE -eq 0) { & docker tag backend:latest backend:previous }
}
# Patch 437: what a manual update goes back to. auto-update.ps1 always passes -ImageWaitMinutes.
$manual = $From -and -not $oldCommit -and -not $script:calledByAuto
function Get-DbRevision {
    $text = (Invoke-Quiet { docker compose -f compose.yml exec -T db psql -U postgres -d app -tAc "select version_num from alembic_version" 2>$null } | Out-String).Trim()
    $last = ($text -split "`r?`n" | Where-Object { $_ } | Select-Object -Last 1)
    if ($last -and $last.Trim() -match "^[A-Za-z0-9_]+$") { return $last.Trim() }
    return ""
}
$preRevision = if ($manual -and $runningHealth -eq "healthy") { Get-DbRevision } else { "" }
# The image that is "latest" now, to put it back if the backup turns out to have failed.
$preBuildImage = (Invoke-Quiet { docker image inspect backend:latest --format "{{.Id}}" 2>$null } | Out-String).Trim()
# Patch 431: only an installed copy updated from a release folder, with a package token, downloads the image.
$pulled = $false
if ($From -and -not $oldCommit) {
    $wanted = Get-BuildCommit
    $packageToken = ""
    $tokenHelper = Join-Path $PSScriptRoot "update-token.ps1"
    if (Test-Path -LiteralPath $tokenHelper) { . $tokenHelper; $packageToken = Get-UpdateToken "package" }
    if (-not $packageToken) {
        Write-Host "No package token for this Windows user: the program is built on this computer."
        Write-ImageNote "built" $wanted ""
    } elseif ($wanted) {
        Write-Host "Downloading the program GitHub built for version $($wanted.Substring(0,7)) ..."
        $why = Get-PublishedImage $wanted $packageToken
        Write-Timing "pull"
        if ($why) {
            Write-Warning "Building on this computer instead: $why"
            Write-ImageNote "built" $wanted $why
        } else {
            $pulled = $true
            Write-Host "Downloaded."
            Write-ImageNote "pulled" $wanted ""
        }
    }
    $packageToken = $null
}
if (-not $pulled) {
    & docker compose -f compose.yml build backend
    $buildCode = $LASTEXITCODE
    Write-Timing "build"
    if ($buildCode -ne 0) { Stop-Here "The build failed. The running program was not changed." }
}

# Nothing restarts before the backup has finished and succeeded.
if ((Complete-Backup) -ne 0) {
    if ($preBuildImage) { Invoke-Quiet { docker tag $preBuildImage backend:latest } }
    Stop-Here "The backup failed, so the program was not restarted. Read backups\last-run.json. The new files are in place: fix the backup, then run the update again."
}

# ------------------------------------------------------------ 4. restart
Step "4/5  Restarting"
if ($pulled) { & docker compose -f compose.yml up -d --no-build } else { & docker compose -f compose.yml up -d }
$upCode = $LASTEXITCODE
Write-Timing "restart"
# With HTTPS on, "up -d" itself fails when the new program does not become healthy (the proxy waits for it),
# so a manual update that can be undone carries on to the check below (patch 437).
if ($upCode -ne 0 -and -not $preRevision) { Stop-Here "Restart failed. See the way back below." }

$healthy = $false
# MAYONDON_WAIT_FACTOR shortens the waits; only the tests set it (test-auto-update.sh).
$waitFactor = 1.0
if ($env:MAYONDON_WAIT_FACTOR -match "^[0-9.]+$") { $waitFactor = [double]$env:MAYONDON_WAIT_FACTOR }
$deadline = (Get-Date).AddMinutes(6 * $waitFactor)
# Patch 428: every 2 seconds (was 5); the container id is asked for only until it is known.
$id = ""
while ((Get-Date) -lt $deadline) {
    if (-not $id) { $id = (& docker compose -f compose.yml ps -q backend | Out-String).Trim() }
    if ($id) {
        $state = (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $id 2>$null } | Out-String).Trim()
        if ($state -eq "healthy") { $healthy = $true; break }
    }
    Start-Sleep -Seconds 2
}
Write-Timing "health"
if ($healthy -and $upCode -ne 0) { Stop-Here "Restart failed, although the program is running. Tell the developers." }

# ------------------------------------------------------------- 5. check
Step "5/5  Checking"
# Patch 428: a healthy program needs no log read. Every "STOP" of the start-up database step ends the
# container before the program runs (entrypoint.sh, app/migrate_on_start.py), so it cannot be healthy
# after one. Only a program that did not come up healthy has its log read, to show the reason.
$log = ""
if ($healthy) {
    Write-Host "The database update result is in the program log (line [migrate]): docker compose -f compose.yml logs backend --tail 40"
} else {
    $log = (Invoke-Quiet { docker compose -f compose.yml logs backend --tail 500 2>&1 } | Out-String)
    $migrateLine = ($log -split "`r?`n" | Where-Object { $_ -match "\[migrate\]" } | Select-Object -Last 1)
    if ($migrateLine) { Write-Host $migrateLine }
}

Write-Timing "check"
Write-TimingTotal

# Patch 436: "healthy" does not say WHICH version answers. The new image carries its build-info.json, so ask
# the running container. Only for an installed copy whose new Dockerfile puts the file there.
$wrongVersion = $false
$dockerfile = Join-Path $repoRoot "backend\Dockerfile"
$expected = Get-BuildCommit
if ($healthy -and $From -and -not $oldCommit -and $expected -and (Test-Path -LiteralPath $dockerfile) -and
    (Select-String -LiteralPath $dockerfile -SimpleMatch "/app/backend/build-info.json" -Quiet)) {
    $running = ""; $answer = ""
    foreach ($try in 1..3) {
        $answer = (Invoke-Quiet { docker compose -f compose.yml exec -T backend cat /app/backend/build-info.json 2>&1 } | Out-String)
        if ($answer -match '"full"\s*:\s*"([0-9a-f]{40})"') { $running = $Matches[1]; break }
        if ($answer -match "No such file") { $running = "an older version"; break }
        Start-Sleep -Seconds 2
    }
    if ($running -eq $expected) { Write-Host "The running program is version $($expected.Substring(0, 7))." }
    elseif ($running) { $wrongVersion = $true }
    # Docker did not answer: that is no proof of a wrong version, so only say so.
    else { Write-Warning "Could not read the running version. Check it in the program: footer, Version." }
}
if ($wrongVersion) {
    Write-Host ""
    Write-Host "STOPPED: the program is healthy but it is NOT the new version ($($expected.Substring(0, 7))). It runs: $running." -ForegroundColor Red
    Write-Host "Do not retry blindly; tell the developers. A backup was made at the start (backups\)."
    exit 1
}

if ($healthy) {
    # Every update leaves the older program image without a name (only backend:latest and
    # backend:previous keep one). Remove those unnamed images so the disk does not fill
    # up over the years (decision 76). Only after a healthy update; a failure is ignored.
    Invoke-Quiet { docker image prune -f *> $null }
    Write-Host ""
    Write-Host "UPDATE DONE. The program is healthy." -ForegroundColor Green
    if ($oldCommit -and $newCommit) { Write-Host "Version: $($oldCommit.Substring(0,7)) -> $($newCommit.Substring(0,7))" }
    if ($From -and -not $oldCommit) {
        $installedNow = Get-BuildCommit
        if ($installedNow) { try { Set-Content -LiteralPath $markerFile -Value $installedNow -Encoding ASCII } catch { } }
    }
    Write-Host "Check it: sign in, open Records and Issuances. The old image is kept as backend:previous."
    exit 0
}

Write-Host ""
Write-Host "THE UPDATE DID NOT COME UP HEALTHY." -ForegroundColor Red

# Patch 437: the same undo as auto-update.ps1 (patches 404, 433), for an update run by hand.
if ($preRevision -and $preBuildImage) {
    $revision = Get-DbRevision
    $databaseBack = $revision -eq $preRevision
    $stopped = $false
    if ($revision -and -not $databaseBack) {
        Write-Host "The new version had changed the database ($preRevision to $revision). Trying to take that change back ..."
        Invoke-Quiet { docker compose -f compose.yml stop backend 2>&1 | Out-Null }
        $stopped = $true
        Invoke-Quiet { docker compose -f compose.yml run --rm --no-deps -T --entrypoint python backend -m app.rollback_cli $preRevision 2>&1 | ForEach-Object { Write-Host "$_" } }
        $databaseBack = ($LASTEXITCODE -eq 0) -and ((Get-DbRevision) -eq $preRevision)
    }
    if ($databaseBack) {
        Write-Host "Putting the previous program back ..."
        Invoke-Quiet { docker tag $preBuildImage backend:latest }
        Invoke-Quiet { docker compose -f compose.yml up -d --no-build --force-recreate backend 2>&1 | Out-Null }
        $deadline = (Get-Date).AddMinutes(4 * $waitFactor)
        while ((Get-Date) -lt $deadline) {
            $id = (Invoke-Quiet { docker compose -f compose.yml ps -q backend 2>$null } | Out-String).Trim()
            $state = if ($id) { (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $id 2>$null } | Out-String).Trim() } else { "" }
            if ($state -eq "healthy") {
                # Start anything the failed restart left stopped (the HTTPS proxy).
                Invoke-Quiet { docker compose -f compose.yml up -d --no-build 2>&1 | Out-Null }
                Write-Host "THE PREVIOUS VERSION IS BACK and no records were lost. The new version is NOT installed; tell the developers and do not run the update again." -ForegroundColor Yellow
                exit 1
            }
            Start-Sleep -Seconds 2
        }
    } elseif ($stopped) {
        Invoke-Quiet { docker compose -f compose.yml up -d --no-build backend 2>&1 | Out-Null }
    }
    Write-Host "It could not be undone automatically."
}
Write-Host "Read the reason:  docker compose -f compose.yml logs backend --tail 40"
Write-Host "Nothing was undone automatically. Your data is safe: a backup was made at the start (backups\)."
Write-Host "The way back, only if the developers cannot fix it quickly:"
if ($oldCommit) { Write-Host "  1. git checkout $oldCommit" }
Invoke-Quiet { docker image inspect backend:previous *> $null }
if ($LASTEXITCODE -eq 0) {
    Write-Host "  2. docker tag backend:previous backend:latest     (the program that ran before; no internet needed)"
} else {
    Write-Host "  2. docker compose -f compose.yml build backend    (needs internet unless the libraries are cached)"
}
Write-Host "  3. If the log says the database is NEWER than the program, restore the backup first:"
Write-Host "       .\scripts\restore-db.ps1 -BackupFile .\backups\<newest mayondon-db-... or mayondon-premigrate-... file> [-KeyFile <USB>\backup-private.pem]"
Write-Host "  4. docker compose -f compose.yml up -d --no-build --force-recreate backend"
exit 1
