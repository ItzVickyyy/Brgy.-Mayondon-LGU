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
# Order: safety backup (the update stops if it fails) -> new code -> build ->
# restart -> wait until healthy -> check the database update line in the log.
# The program itself saves one more safety copy before it changes the database
# (mayondon-premigrate-*.dump in backups\).
# If something fails the script does NOT undo anything by itself (the database may
# already be newer than the old program): it prints the exact way back.

param(
    [string]$From
)

$ErrorActionPreference = "Stop"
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
function Stop-Here([string]$text) { Write-Timing "stopped after"; Write-TimingTotal; Write-Host ""; Write-Host "STOPPED: $text" -ForegroundColor Red; exit 1 }

# Native programs write progress to stderr; with $ErrorActionPreference = "Stop"
# PowerShell 5.1 would treat that as an error as soon as the output is redirected.
function Invoke-Quiet([scriptblock]$block) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { & $block } finally { $ErrorActionPreference = $old }
}

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot ".env"))) { Stop-Here "No .env here. This is not an installed system (run Install-Mayondon.cmd)." }
Invoke-Quiet { docker info *> $null }
if ($LASTEXITCODE -ne 0) { Stop-Here "Docker Desktop is not running. Open it, wait until it is running, then run the update again." }

$oldCommit = $null
if (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) {
    $oldCommit = (Invoke-Quiet { git rev-parse HEAD 2>$null } | Out-String).Trim()
}

# ------------------------------------------------------------ 1. backup
Step "1/5  Safety backup"
& (Join-Path $PSScriptRoot "scheduled-backup.ps1")
$backupCode = $LASTEXITCODE
Write-Timing "backup"
if ($backupCode -ne 0) { Stop-Here "The backup failed, so nothing was changed. Read backups\last-run.json." }

# --------------------------------------------------------- 2. new code
Step "2/5  Getting the new version"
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
# ---------------------------------------------- 3. keep the old image
Step "3/5  Building the new version (the program keeps running until the build is done)"
# The program that runs now is kept as backend:previous, but only when it is healthy:
# if a failed update is run again, "latest" is the bad one and must not replace the
# last good copy (decision 75). The way back below uses it and needs no internet.
$runningId = (Invoke-Quiet { docker compose -f compose.yml ps -q backend 2>$null } | Out-String).Trim()
$runningHealth = if ($runningId) { (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $runningId 2>$null } | Out-String).Trim() } else { "" }
if ($runningHealth -eq "healthy") {
    Invoke-Quiet { docker image inspect backend:latest *> $null }
    if ($LASTEXITCODE -eq 0) { & docker tag backend:latest backend:previous }
}
& docker compose -f compose.yml build backend
$buildCode = $LASTEXITCODE
Write-Timing "build"
if ($buildCode -ne 0) { Stop-Here "The build failed. The running program was not changed." }

# ------------------------------------------------------------ 4. restart
Step "4/5  Restarting"
& docker compose -f compose.yml up -d
$upCode = $LASTEXITCODE
Write-Timing "restart"
if ($upCode -ne 0) { Stop-Here "Restart failed. See the way back below." }

$healthy = $false
# MAYONDON_WAIT_FACTOR shortens the waits; only the tests set it (test-auto-update.sh).
$waitFactor = 1.0
if ($env:MAYONDON_WAIT_FACTOR -match "^[0-9.]+$") { $waitFactor = [double]$env:MAYONDON_WAIT_FACTOR }
$deadline = (Get-Date).AddMinutes(6 * $waitFactor)
while ((Get-Date) -lt $deadline) {
    $id = (& docker compose -f compose.yml ps -q backend | Out-String).Trim()
    if ($id) {
        $state = (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $id 2>$null } | Out-String).Trim()
        if ($state -eq "healthy") { $healthy = $true; break }
    }
    Start-Sleep -Seconds 5
}
Write-Timing "health"

# ------------------------------------------------------------- 5. check
Step "5/5  Checking"
$log = (Invoke-Quiet { docker compose -f compose.yml logs backend --tail 500 2>&1 } | Out-String)
$migrateLine = ($log -split "`r?`n" | Where-Object { $_ -match "\[migrate\]" } | Select-Object -Last 1)
if ($migrateLine) { Write-Host $migrateLine }
elseif ($healthy) {
    # The [migrate] line is not in the log tail: ask the database instead.
    $cur = (Invoke-Quiet { docker compose -f compose.yml exec -T backend alembic current 2>&1 } | Out-String)
    $rev = ($cur -split "`r?`n" | Where-Object { $_ -match "^[0-9a-f]{12}\b" } | Select-Object -Last 1)
    if ($rev) { Write-Host "Database revision: $($rev.Trim())" }
}

Write-Timing "check"
Write-TimingTotal

if ($healthy -and $log -notmatch "\[migrate\] STOP") {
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
