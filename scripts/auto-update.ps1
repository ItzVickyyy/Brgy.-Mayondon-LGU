# Automatic update. update-watcher.ps1 (the Task Scheduler task made by
# register-update-task.ps1) runs it; it can also be run by hand:
#   .\scripts\auto-update.ps1 -CheckOnly      shows what it would do and changes nothing
#   .\scripts\auto-update.ps1 -CheckOnly -Record   the same, and writes backups\update-state.json
#                                              (what the program's notification reads)
#   .\scripts\auto-update.ps1                 installs, but ONLY inside an update window (see below)
#   .\scripts\auto-update.ps1 -Now            installs now, at any hour (what the Update
#                                              button in the program asks for)
#
# Update-time rule: without -Now it installs only inside an update window. A window starts at
# each time in -NightFrom (one or several, comma-separated; default 17:00,01:00,09:00, that is
# 5 PM, 1 AM and 9 AM every day) and lasts -NightHours (default 3). At any other time it only
# records that a version is waiting, so nobody is interrupted at work; an administrator can
# still press Update in the program.
#
# What it does:
#   1. Asks GitHub which commit the APPROVED branch points to (default: "Production",
#      the release branch of docs/05 section 2). Only that branch is ever installed,
#      never "master", so work in progress cannot reach the barangay computer.
#   2. If that commit is already installed, or already failed here once, it stops.
#   3. Otherwise it downloads exactly that commit as a ZIP into a temporary folder and
#      runs update.ps1 -From <that folder>. update.ps1 starts an encrypted backup while it builds
#      and does not restart the program until the backup has succeeded (patch 428); .env, backups\ and the
#      database are never touched by the copy.
#   4. If the new version does not come up healthy it puts the previous program image
#      back, but ONLY when the database was not changed. If the database was changed it
#      leaves everything as it is and says so: the developers must look at it.
#   5. It writes backups\last-autoupdate.json (no secrets), backups\update-state.json (what
#      the program's notification shows: up_to_date, available, updating or failed), the log
#      backups\auto-update.log, and the installed commit in .installed-commit. Without that
#      file (a first install, or a manual update) the commit in frontend\build-info.json is
#      taken as the installed version. A run fixes the old commit in that file before the new files
#      are copied, so a build that fails half way is never mistaken for "up to date" (patch 404).
#
# Private repository (patch 429, decision 166): if a token was stored with set-update-token.ps1 every request
# to GitHub signs in with it (the Git address with Basic, the API with Bearer; the archive comes from the API
# and is followed to its signed address WITHOUT the token). Without a token file nothing changes. A token that
# GitHub refuses (401) is dropped for that request and tried again without it, so an expired token cannot stop
# updates while the repository is public. A refusal that remains, or a rate limit (403, 429), never marks a
# commit as failed: it is written to backups\update-github-block.json (what Check-Mayondon shows), and after a
# 403 or 429 no look asks GitHub again until the pause ends (-Now, the Update button, ignores the pause).
#
# It does nothing on a Git clone (the development computer), when .env is missing,
# when Docker or the program is not running, or when GitHub cannot be reached.
# Exit code: 0 = updated, nothing to do or skipped, 1 = failed or rolled back.

param(
    [string]$Repo = "ItzVickyyy/Brgy.-Mayondon-LGU",
    [string]$Ref = "Production",
    [switch]$CheckOnly,
    # With -CheckOnly: also write backups\update-state.json (nothing else is changed).
    [switch]$Record,
    # Install even outside the night window (manual run, or the Update button).
    [switch]$Now,
    # The update windows: each starts at one of these times (24-hour HH:mm, comma-separated,
    # up to 6) and lasts -NightHours hours.
    [ValidatePattern("^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9]){0,5}$")]
    [string]$NightFrom = "17:00,01:00,09:00",
    [ValidateRange(1, 8)]
    [int]$NightHours = 3,
    # Only for tests: where the GitHub API and the archive downloads come from.
    [string]$ApiBase = "https://api.github.com",
    [string]$ArchiveBase = "https://github.com"
)

$ErrorActionPreference = "Stop"
$script:runStart = Get-Date
$ProgressPreference = "SilentlyContinue"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$backups = Join-Path $repoRoot "backups"
New-Item -ItemType Directory -Path $backups -Force | Out-Null
$statusFile = Join-Path $backups "last-autoupdate.json"
$logFile = Join-Path $backups "auto-update.log"
$markerFile = Join-Path $repoRoot ".installed-commit"
$stateFile = Join-Path $backups "update-state.json"
$requestFile = Join-Path $backups "update-request.json"
$blockFile = Join-Path $backups "update-github-block.json"
$script:work = $null
$script:knownFailed = ""
$script:stateInstalled = ""
$script:stateTarget = ""
$script:stateNotes = $null

# The optional update token (patch 429). Without a token file $script:token stays empty and nothing below changes.
$tokenHelper = Join-Path $PSScriptRoot "update-token.ps1"
if (Test-Path -LiteralPath $tokenHelper) { . $tokenHelper } else { function Get-UpdateToken { return "" } }
$script:token = Get-UpdateToken
$script:tokenRefused = $false

# The log is appended to (a run that only waits for the night must not wipe the last install's
# log); it starts again when it grows past 1 MB.
if (-not $CheckOnly) {
    try {
        if ((Test-Path -LiteralPath $logFile) -and (Get-Item -LiteralPath $logFile).Length -gt 1MB) { Remove-Item -LiteralPath $logFile -Force }
        Start-Transcript -Path $logFile -Append | Out-Null
    } catch { }
}

# The Barangay Main PC gets its nightly restart task from here, because nobody has to be at
# the computer for it: the watcher runs this file fresh every few minutes, also right after an update.
if ($env:COMPUTERNAME -eq "DESKTOP-IRA61EU" -and (-not $CheckOnly -or $Record) -and
    -not (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) -and
    -not (Test-Path -LiteralPath (Join-Path $backups "auto-restart.off"))) {
    try {
        if (-not (Get-ScheduledTask -TaskName "Mayondon Nightly Restart" -ErrorAction SilentlyContinue)) {
            & (Join-Path $PSScriptRoot "register-restart-task.ps1")
        }
    } catch {
        try { Add-Content -LiteralPath (Join-Path $backups "auto-restart.log") -Value "$((Get-Date).ToString('s')) task not registered: $($_.Exception.Message)" } catch { }
    }
}

# The Barangay Main PC gets its AnyDesk support-window tasks from here, same pattern as the restart task.
if ($env:COMPUTERNAME -eq "DESKTOP-IRA61EU" -and (-not $CheckOnly -or $Record) -and
    -not (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) -and
    -not (Test-Path -LiteralPath (Join-Path $backups "anydesk.off"))) {
    try {
        $anyDeskMissing = @("Mayondon AnyDesk Open", "Mayondon AnyDesk Watch", "Mayondon AnyDesk Close") |
            Where-Object { -not (Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue) }
        if ($anyDeskMissing) {
            & (Join-Path $PSScriptRoot "register-anydesk-task.ps1")
        }
    } catch {
        try { Add-Content -LiteralPath (Join-Path $backups "anydesk.log") -Value "$((Get-Date).ToString('s')) task not registered: $($_.Exception.Message)" } catch { }
    }
}

# A version that already failed here is remembered until a newer one appears.
if (Test-Path -LiteralPath $statusFile) {
    try {
        $old = Get-Content -LiteralPath $statusFile -Raw | ConvertFrom-Json
        if ($old.failed_sha) { $script:knownFailed = [string]$old.failed_sha }
    } catch { }
}

function Invoke-Quiet([scriptblock]$block) {
    $keep = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { & $block } finally { $ErrorActionPreference = $keep }
}

# The clock; MAYONDON_CLOCK lets the tests pretend it is another time (nothing else sets it).
function Get-Clock {
    if ($env:MAYONDON_CLOCK) {
        try { return [datetime]::Parse($env:MAYONDON_CLOCK, [Globalization.CultureInfo]::InvariantCulture) } catch { }
    }
    return Get-Date
}
function Test-NightWindow {
    $now = (Get-Clock).TimeOfDay
    foreach ($start in ($NightFrom -split ",")) {
        $from = [datetime]::ParseExact($start, "HH:mm", [Globalization.CultureInfo]::InvariantCulture).TimeOfDay
        $to = $from + [TimeSpan]::FromHours($NightHours)
        if ($to.TotalHours -le 24) {
            if ($now -ge $from -and $now -lt $to) { return $true }
        } elseif ($now -ge $from -or $now -lt ($to - [TimeSpan]::FromHours(24))) {
            return $true
        }
    }
    return $false
}

# What the program shows in its notification (no secrets): up_to_date, available, updating, failed.
function Write-State([string]$state, [string]$message) {
    try {
        $tmp = "$stateFile.tmp"
        $body = [ordered]@{
            checked_at = (Get-Date).ToString("o"); state = $state
            installed = $script:stateInstalled; target = $script:stateTarget; message = $message
        }
        # Patch 441: the release notes of the waiting version, only while it is waiting.
        if ($state -eq "available" -and $script:stateNotes) { $body["notes"] = $script:stateNotes }
        ($body | ConvertTo-Json -Depth 5) | Set-Content -LiteralPath $tmp -Encoding UTF8
        Move-Item -LiteralPath $tmp -Destination $stateFile -Force
    } catch { }
}

$script:installClock = $null
function Format-Seconds([datetime]$since) { return ([math]::Round(((Get-Date) - $since).TotalSeconds, 1)).ToString("0.0", [Globalization.CultureInfo]::InvariantCulture) }

function Finish([string]$result, [bool]$ok, [string]$message, [string]$target = "", [int]$code = 0) {
    if ($script:installClock) { Write-Host ("[timing] install total: {0} s" -f (Format-Seconds $script:installClock)) }
    Write-Host ""
    Write-Host "AUTO UPDATE: $result. $message"
    if (-not $CheckOnly -or $Record) {
        $state = switch ($result) {
            "up_to_date" { "up_to_date" }
            "updated" { "up_to_date" }
            "would_update" { "available" }
            "waiting_for_night" { "available" }
            "failed" { "failed" }
            "rolled_back" { "failed" }
            # A version that failed here before is "skipped" with ok = false; other skips change nothing.
            "skipped" { if (-not $ok) { "failed" } else { "" } }
            default { "" }
        }
        if ($state) {
            if ($target) { $script:stateTarget = $target.Substring(0, 7) }
            Write-State $state $message
        }
    }
    # An administrator's request from the program is used up once this run has looked at it.
    if ($Now -and -not $CheckOnly -and (Test-Path -LiteralPath $requestFile)) {
        try { Remove-Item -LiteralPath $requestFile -Force } catch { }
    }
    if (-not $CheckOnly) {
        $failed = $script:knownFailed
        if ($result -eq "updated") { $failed = "" }
        elseif ($result -eq "failed" -or $result -eq "rolled_back") { $failed = $target }
        try {
            ([ordered]@{
                finished_at = (Get-Date).ToString("o"); ok = $ok; result = $result
                message = $message; target = $target; failed_sha = $failed
            } | ConvertTo-Json) | Set-Content -LiteralPath $statusFile -Encoding UTF8
        } catch { }
    }
    if ($script:work -and (Test-Path -LiteralPath $script:work)) {
        try { Remove-Item -LiteralPath $script:work -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    }
    if (-not $CheckOnly) { try { Stop-Transcript | Out-Null } catch { } }
    exit $code
}

function Test-BackendHealthy {
    $id = (Invoke-Quiet { docker compose -f compose.yml ps -q backend 2>$null } | Out-String).Trim()
    if (-not $id) { return $false }
    $state = (Invoke-Quiet { docker inspect --format "{{.State.Health.Status}}" $id 2>$null } | Out-String).Trim()
    return ($state -eq "healthy")
}
# MAYONDON_WAIT_FACTOR shortens the waits; only the tests set it (test-auto-update.sh).
$waitFactor = 1.0
if ($env:MAYONDON_WAIT_FACTOR -match "^[0-9.]+$") { $waitFactor = [double]$env:MAYONDON_WAIT_FACTOR }
function Wait-BackendHealthy([int]$minutes) {
    $deadline = (Get-Date).AddMinutes($minutes * $waitFactor)
    while ((Get-Date) -lt $deadline) {
        if (Test-BackendHealthy) { return $true }
        Start-Sleep -Seconds 5
    }
    return $false
}
function Get-DbRevision {
    $text = (Invoke-Quiet { docker compose -f compose.yml exec -T db psql -U postgres -d app -tAc "select version_num from alembic_version" 2>$null } | Out-String).Trim()
    $last = ($text -split "`r?`n" | Where-Object { $_ } | Select-Object -Last 1)
    if ($last -and $last.Trim() -match "^[A-Za-z0-9_]+$") { return $last.Trim() }
    return ""
}
function Get-ErrorCode($err) {
    try { if ($err.Exception.Response) { return [int]$err.Exception.Response.StatusCode } } catch { }
    return 0
}
# One header of an error answer, "" when absent (Windows PowerShell 5.1 and PowerShell 7 keep headers differently).
function Get-ErrorHeader($err, [string]$name) {
    try {
        $headers = $err.Exception.Response.Headers
        $value = $null
        try { $value = $headers[$name] } catch { }
        if (-not $value) { try { $value = ($headers.GetValues($name) | Select-Object -First 1) } catch { } }
        if (-not $value) { try { $value = $headers.$name } catch { } }
        return [string]$value
    } catch { return "" }
}

# ---- signing in to GitHub (patch 429)
function New-GitHubHeaders([string]$kind, [bool]$signedIn) {
    $headers = @{ "User-Agent" = "Mayondon-AutoUpdate" }
    if ($kind -eq "api") { $headers["Accept"] = "application/vnd.github+json" }
    if ($signedIn -and $script:token) {
        if ($kind -eq "git") {
            $headers["Authorization"] = "Basic " + [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:" + $script:token))
        } else {
            $headers["Authorization"] = "Bearer " + $script:token
        }
    }
    return $headers
}
# Runs $call (it receives the headers) with the token; when GitHub answers 401 the token is refused: remember
# that and run it once more without the token (works while the repository is public).
function Invoke-Authed([string]$kind, [scriptblock]$call) {
    if ($script:token -and -not $script:tokenRefused) {
        try { return (& $call (New-GitHubHeaders $kind $true)) }
        catch {
            if ((Get-ErrorCode $_) -ne 401) { throw }
            $script:tokenRefused = $true
        }
    }
    return (& $call (New-GitHubHeaders $kind $false))
}

# backups\update-github-block.json: what Check-Mayondon shows when GitHub does not let the updater in.
# kind: backoff (rate limit or 403: no look until "until"), refused (401 or access denied: needs a person),
# token_refused (the token was refused but the repository answered without it).
function Write-Block([string]$kind, [int]$http, [string]$until, [string]$message) {
    try {
        ([ordered]@{ kind = $kind; at = (Get-Date).ToString("o"); http = $http; until = $until; message = $message } |
            ConvertTo-Json) | Set-Content -LiteralPath $blockFile -Encoding UTF8
    } catch { }
}
function Clear-Block { try { if (Test-Path -LiteralPath $blockFile) { Remove-Item -LiteralPath $blockFile -Force } } catch { } }
# The pause after a 403 or 429, or $null.
function Get-ActiveBackoff {
    if (-not (Test-Path -LiteralPath $blockFile)) { return $null }
    try {
        $b = Get-Content -LiteralPath $blockFile -Raw | ConvertFrom-Json
        if ([string]$b.kind -ne "backoff") { return $null }
        $until = [datetimeoffset]::MinValue
        if ($b.until -is [datetime]) { $until = [datetimeoffset]$b.until.ToLocalTime() }
        elseif (-not [datetimeoffset]::TryParse([string]$b.until, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$until)) { return $null }
        if ($until.LocalDateTime -gt (Get-Date)) { return @{ Until = $until.LocalDateTime; Message = [string]$b.message } }
    } catch { }
    return $null
}
# GitHub said 401, 403 or 429 to a request. Writes the block note and ends the run WITHOUT marking any
# commit as failed (a sign-in problem says nothing about the version).
function Stop-OnRefusal($err, [string]$what) {
    $http = Get-ErrorCode $err
    $signedIn = if ($script:tokenRefused) { "refused" } elseif ($script:token) { "used" } else { "none" }
    if ($http -eq 429 -or $http -eq 403) {
        $minutes = 60
        $limited = ((Get-ErrorHeader $err "X-RateLimit-Remaining") -eq "0") -or ((Get-ErrorHeader $err "Retry-After") -ne "") -or $http -eq 429
        if ($limited) {
            $epoch = 0L
            if ([int64]::TryParse((Get-ErrorHeader $err "X-RateLimit-Reset"), [ref]$epoch) -and $epoch -gt 0) {
                $wait = ([DateTimeOffset]::FromUnixTimeSeconds($epoch).LocalDateTime - (Get-Date)).TotalMinutes
                if ($wait -gt 1) { $minutes = [math]::Min([math]::Ceiling($wait), 120) }
            }
            $message = "GitHub says too many requests were made (HTTP $http, $what)."
        } elseif ($signedIn -eq "none") {
            $message = "GitHub refused the request (HTTP $http, $what)."
        } else {
            $message = "GitHub refused the update token for this repository (HTTP $http, $what): check that the token was made for it with Contents: Read-only."
        }
        $until = (Get-Date).AddMinutes($minutes)
        $message = "$message No look at GitHub is made until $($until.ToString('HH:mm')); an administrator pressing Update still tries."
        Write-Block "backoff" $http $until.ToString("o") $message
        Finish "auth_failed" $true $message
    }
    if ($signedIn -eq "none") {
        $message = "GitHub asked for a sign-in (HTTP $http, $what). The repository may have been made private: store a read-only update token with scripts\set-update-token.ps1. Nothing was changed."
    } else {
        $message = "GitHub refused the update token (HTTP $http, $what): it is expired, revoked or for another repository. Make a new read-only token and store it with scripts\set-update-token.ps1. Nothing was changed."
    }
    Write-Block "refused" $http "" $message
    Finish "auth_failed" $false $message "" 1
}

# The approved commit WITHOUT the GitHub API (patch 416, decision 159). The API allows 60 requests per
# hour for every anonymous address and answers 403 after that; an office or home connection shared with
# other people can use them all, and the look every 15 minutes then fails for the rest of the hour. The
# plain Git address of the repository ("info/refs", the page `git ls-remote` reads) lists every branch
# with its commit and is not part of that limit. Result: ok (Sha is set), missing (GitHub answered but
# the branch is not there) or error (anything else; the caller then asks the API as before).
function Get-BranchCommit {
    $none = @{ Result = "error"; Sha = ""; Error = $null }
    try {
        $answer = Invoke-Authed "git" { param($h) Invoke-WebRequest -UseBasicParsing -Uri "$ArchiveBase/$Repo/info/refs?service=git-upload-pack" -Headers $h -TimeoutSec 30 }
        $text = $answer.Content
        if ($text -is [byte[]]) { $text = [Text.Encoding]::ASCII.GetString($text) }
        $text = [string]$text
        if ($text -notmatch "# service=git-upload-pack") { return $none }
        # Each line starts with four hex digits (its length) right before the commit: the 40 characters
        # in front of the space are the commit.
        $found = [regex]::Match($text, "([0-9a-f]{40}) refs/heads/" + [regex]::Escape($Ref) + "(?![\w./-])")
        if ($found.Success) { return @{ Result = "ok"; Sha = $found.Groups[1].Value } }
        return @{ Result = "missing"; Sha = "" }
    } catch {
        # 401, 403 and 429 are not "unreachable": the caller must tell a sign-in problem from a network one.
        $code = Get-ErrorCode $_
        if ($code -eq 401 -or $code -eq 403 -or $code -eq 429) { return @{ Result = "auth"; Sha = ""; Error = $_ } }
        return $none
    }
}

# Downloads the ZIP of one commit. Without a token: the public archive address, as always. With a token: the
# API's zipball address (a private repository's archive cannot be fetched from github.com with a token); the
# API answers with a redirect to a signed address, which is followed here WITHOUT the token so the token is
# only ever sent to the API.
# ---- the release notes of the waiting version (patch 441)
# Frontend files are not part of the installed copy, so the notes come from the waiting commit's own
# frontend/src/config/releases.json: fetched ONCE per waiting commit (a look for a commit that update-state.json
# already names fetches nothing and keeps what was recorded) and never allowed to fail or delay a look.
# Result: { version, items: [{ text, audience }] } (at most 12 items of 200 characters), or $null.
function Get-CleanNotes([string]$version, $changes) {
    if ($version -notmatch "^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$") { return $null }
    $items = New-Object System.Collections.ArrayList
    foreach ($change in @($changes)) {
        if ($items.Count -ge 12) { break }
        $text = ""
        try { $text = [string]$change.text } catch { }
        $text = ($text -replace "[\x00-\x1f]", " ").Trim()
        if (-not $text) { continue }
        if ($text.Length -gt 200) { $text = $text.Substring(0, 200) }
        $audience = "all"
        try { if ([string]$change.audience -eq "admin") { $audience = "admin" } } catch { }
        [void]$items.Add([ordered]@{ text = $text; audience = $audience })
    }
    if ($items.Count -eq 0) { return $null }
    return [ordered]@{ version = $version; items = @($items) }
}
function Get-WaitingNotes([string]$target, [string]$short) {
    try {
        if (Test-Path -LiteralPath $stateFile) {
            $old = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
            if ([string]$old.target -eq $short) {
                if ($old.notes) { return (Get-CleanNotes ([string]$old.notes.version) $old.notes.items) }
                return $null
            }
        }
    } catch { }
    if (-not ($CheckOnly -and $Record)) { return $null }
    try {
        $answer = Invoke-Authed "api" {
            param($h)
            $h["Accept"] = "application/vnd.github.raw+json"
            Invoke-WebRequest -UseBasicParsing -Uri "$ApiBase/repos/$Repo/contents/frontend/src/config/releases.json?ref=$target" -Headers $h -TimeoutSec 15
        }
        $text = $answer.Content
        if ($text -is [byte[]]) { $text = [Text.Encoding]::UTF8.GetString($text) }
        $text = ([string]$text).TrimStart([char]0xFEFF)
        if (-not $text -or $text.Length -gt 2MB) { return $null }
        $newest = @(($text | ConvertFrom-Json).releases)[0]
        if (-not $newest) { return $null }
        return (Get-CleanNotes ([string]$newest.version) $newest.changes)
    } catch {
        Write-Host "[notes] release notes of $short not recorded ($($_.Exception.Message))"
        return $null
    }
}

function Save-Release([string]$commit, [string]$file) {
    if ($script:token -and -not $script:tokenRefused) {
        try {
            $first = New-GitHubHeaders "api" $true
            $location = ""
            try {
                Invoke-WebRequest -UseBasicParsing -Uri "$ApiBase/repos/$Repo/zipball/$commit" -Headers $first -MaximumRedirection 0 -OutFile $file -TimeoutSec 900
            } catch {
                $code = Get-ErrorCode $_
                if ($code -notin @(301, 302, 303, 307, 308)) { throw }
                $location = Get-ErrorHeader $_ "Location"
            }
            if ($location) {
                Invoke-WebRequest -UseBasicParsing -Uri $location -OutFile $file -Headers (New-GitHubHeaders "download" $false) -TimeoutSec 900
            }
            return
        } catch {
            if ((Get-ErrorCode $_) -ne 401) { throw }
            $script:tokenRefused = $true
        }
    }
    Invoke-WebRequest -UseBasicParsing -Uri "$ArchiveBase/$Repo/archive/$commit.zip" -OutFile $file -Headers (New-GitHubHeaders "download" $false) -TimeoutSec 900
}

try {
    # ------------------------------------------------------------ safe to run here?
    if (Test-Path -LiteralPath (Join-Path $repoRoot ".git")) {
        Finish "skipped" $true "This folder is a Git clone (a development computer); automatic update is only for installed copies."
    }
    if (-not (Test-Path -LiteralPath (Join-Path $repoRoot ".env"))) {
        Finish "skipped" $true "No .env here: this is not an installed system."
    }
    # After a 403 or 429 GitHub is not asked again until the pause ends; an administrator's request (-Now) still tries.
    $pause = Get-ActiveBackoff
    if ($pause -and -not $Now) {
        Finish "skipped" $true "GitHub is not asked until $($pause.Until.ToString('HH:mm')): $($pause.Message)"
    }
    Invoke-Quiet { docker info *> $null }
    if ($LASTEXITCODE -ne 0) { Finish "skipped" $true "Docker Desktop is not running, so nothing was changed." }
    # After a missed run the task starts right at sign-in, while Docker is still starting.
    if (-not (Wait-BackendHealthy 8)) { Finish "skipped" $true "The program is not healthy, so nothing was changed." }

    # ------------------------------------------------ which commit is approved?
    $target = ""
    $branch = Get-BranchCommit
    if ($branch.Result -eq "auth") {
        Stop-OnRefusal $branch.Error "the Git address"
    } elseif ($branch.Result -eq "ok") {
        $target = $branch.Sha
    } elseif ($branch.Result -eq "missing") {
        Finish "no_release" $true "No approved version is published yet (the branch '$Ref' does not exist), so nothing was changed."
    } else {
        try {
            $info = Invoke-Authed "api" { param($h) Invoke-RestMethod -Uri "$ApiBase/repos/$Repo/commits/$Ref" -Headers $h -TimeoutSec 30 }
            $target = [string]$info.sha
        } catch {
            $http = Get-ErrorCode $_
            if ($http -eq 401 -or $http -eq 403 -or $http -eq 429) { Stop-OnRefusal $_ "the commit" }
            if ($http -eq 404 -or $http -eq 422) {
                Finish "no_release" $true "No approved version is published yet (the branch '$Ref' does not exist), so nothing was changed."
            }
            Finish "skipped" $true "GitHub could not be reached ($($_.Exception.Message)); will try again at the next update time."
        }
    }
    if ($target -notmatch "^[0-9a-f]{40}$") { Finish "skipped" $true "GitHub gave an answer that was not understood; nothing was changed." }
    # GitHub let the updater in: any earlier pause or refusal note is out of date. A token that was refused
    # while the repository answered anyway (it is public) stays visible so somebody makes a new one.
    if ($script:tokenRefused) {
        Write-Block "token_refused" 401 "" "GitHub refused the stored update token (expired or revoked?), but the repository answered without it. Updates still work while the repository is public; make a new token and store it with scripts\set-update-token.ps1 before making it private."
    } else {
        Clear-Block
    }
    $short = $target.Substring(0, 7)

    $installed = ""
    if (Test-Path -LiteralPath $markerFile) {
        $text = (Get-Content -LiteralPath $markerFile -Raw).Trim()
        if ($text -match "^[0-9a-f]{40}$") { $installed = $text }
    }
    # A computer that was installed or updated by hand has no .installed-commit. The release
    # archive carries its own commit in frontend\build-info.json (Git fills it in when the archive
    # is made, see .gitattributes), so use that instead of treating the version as unknown. A
    # version that already failed here is not taken from it: its files may be in place while the
    # old program is the one running.
    if (-not $installed) {
        $infoFile = Join-Path $repoRoot "frontend\build-info.json"
        if (Test-Path -LiteralPath $infoFile) {
            try {
                $full = [string]((Get-Content -LiteralPath $infoFile -Raw | ConvertFrom-Json).full)
                if ($full -match "^[0-9a-f]{40}$" -and $full -ne $script:knownFailed) { $installed = $full }
            } catch { }
        }
    }
    $script:stateInstalled = if ($installed) { $installed.Substring(0, 7) } else { "" }
    if ($installed -eq $target) { Finish "up_to_date" $true "Version $short is installed. Nothing to do." $target }
    if ($script:knownFailed -eq $target) {
        Finish "skipped" $false "Version $short failed on this computer before and was not tried again. Waiting for a newer approved version, or ask the developers." $target
    }

    $from = if ($installed) { $installed.Substring(0, 7) } else { "unknown" }
    $script:stateNotes = Get-WaitingNotes $target $short
    if ($CheckOnly) {
        Finish "would_update" $true "Would update from $from to $short (nothing was changed)." $target
    }
    if (-not $Now -and -not (Test-NightWindow)) {
        Finish "waiting_for_night" $true "Version $short is ready (installed: $from). It is installed at the update times ($NightFrom, each for $NightHours hours), or when an administrator presses Update in the program." $target
    }

    # Never go backwards or sideways (for example after a force-push of the branch). Asked only now,
    # just before a real install, so the looks every 15 minutes need no API request (patch 416).
    if ($installed) {
        try {
            $cmp = Invoke-Authed "api" { param($h) Invoke-RestMethod -Uri "$ApiBase/repos/$Repo/compare/$installed...$target" -Headers $h -TimeoutSec 30 }
            if ([string]$cmp.status -ne "ahead") {
                Finish "failed" $false "The approved version $short is not a newer version of the installed one ($($cmp.status)), so it was not installed. Ask the developers." $target 1
            }
        } catch {
            $http = Get-ErrorCode $_
            if ($http -eq 401 -or $http -eq 403 -or $http -eq 429) { Stop-OnRefusal $_ "the comparison" }
            if ($http -eq 404 -or $http -eq 422) {
                # GitHub does not know the installed commit (or the two are unrelated): a developer must look.
                Finish "failed" $false "GitHub could not compare the installed version with $short ($($_.Exception.Message)), so nothing was changed. Ask the developers." $target 1
            }
            # A network hiccup must not mark the version as failed for good: try again tomorrow.
            Finish "skipped" $true "GitHub could not be reached to compare versions ($($_.Exception.Message)); nothing was changed, will try again at the next update time."
        }
    }

    # --------------------------------------------------------------- download
    Write-State "updating" "Updating from $from to $short."
    # Step times (patch 427): "[timing] <step>: <seconds> s" lines in backups\auto-update.log; update.ps1 prints its own.
    $script:installClock = Get-Date
    Write-Host "Downloading version $short ..."
    $script:work = Join-Path ([IO.Path]::GetTempPath()) "mu-$short"
    if (Test-Path -LiteralPath $script:work) { Remove-Item -LiteralPath $script:work -Recurse -Force }
    New-Item -ItemType Directory -Path $script:work | Out-Null
    $zip = Join-Path $script:work "s.zip"
    try {
        Save-Release $target $zip
        Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $script:work "src") -Force
        Write-Host ("[timing] download: {0} s" -f (Format-Seconds $script:installClock))
    } catch {
        $http = Get-ErrorCode $_
        if ($http -eq 401 -or $http -eq 403 -or $http -eq 429) { Stop-OnRefusal $_ "the download" }
        Finish "skipped" $true "The download of $short failed ($($_.Exception.Message)); nothing was changed, will try again at the next update time."
    }
    $inner = Get-ChildItem -LiteralPath (Join-Path $script:work "src") -Directory | Select-Object -First 1
    if (-not $inner -or -not (Test-Path -LiteralPath (Join-Path $inner.FullName "compose.yml")) -or
        -not (Test-Path -LiteralPath (Join-Path $inner.FullName "scripts\update.ps1"))) {
        Finish "failed" $false "The downloaded files for $short do not look like the program, so nothing was changed. Ask the developers." $target 1
    }

    # ---------------------------------------------------------------- update
    $preImage = (Invoke-Quiet { docker image inspect backend:latest --format "{{.Id}}" 2>$null } | Out-String).Trim()
    $preRevision = Get-DbRevision
    Write-Host "Running update.ps1 for version $short (installed: $from) ..."
    # update.ps1 copies the new files (including frontend\build-info.json) BEFORE it builds. If the
    # build or the restart then fails, build-info.json names the new version although the old program
    # is still running, and the next run would wrongly report "up to date" (patch 404). So fix the
    # installed commit in .installed-commit now; only a successful run replaces it below.
    if ($installed -and -not (Test-Path -LiteralPath $markerFile)) {
        try { Set-Content -LiteralPath $markerFile -Value $installed -Encoding ASCII } catch { }
    }
    $code = 1
    $updateClock = Get-Date
    try {
        # Patch 431: with a package token update.ps1 may wait for GitHub's image, until 10 minutes after this run began.
        $imageWait = [math]::Max(0, 10 - ((Get-Date) - $script:runStart).TotalMinutes)
        # Patch 440: CI publishes an image only for Production, so a test channel never waits for one.
        if ($Ref -ne "Production") { $imageWait = 0 }
        & (Join-Path $PSScriptRoot "update.ps1") -From $inner.FullName -ImageWaitMinutes $imageWait
        $code = $LASTEXITCODE
    } catch {
        Write-Host "update.ps1 stopped with an error: $($_.Exception.Message)"
        $code = 1
    }
    Write-Host ("[timing] update.ps1: {0} s" -f (Format-Seconds $updateClock))

    if ($code -eq 0) {
        Set-Content -LiteralPath $markerFile -Value $target -Encoding ASCII
        Finish "updated" $true "Updated from $from to $short. The program is healthy." $target
    }

    # --------------------------------------------------------------- failure
    $postImage = (Invoke-Quiet { docker image inspect backend:latest --format "{{.Id}}" 2>$null } | Out-String).Trim()
    $healthyNow = Wait-BackendHealthy 1
    if ($postImage -eq $preImage -and $healthyNow) {
        Finish "failed" $false "The update to $short stopped before the program was changed (see backups\auto-update.log). The program is running as before." $target 1
    }
    if ($healthyNow) {
        Finish "failed" $false "The update to $short reported a problem, but the program is running. The developers should check backups\auto-update.log." $target 1
    }
    $postRevision = Get-DbRevision
    if ($preImage -and $preRevision -and $postRevision -eq $preRevision) {
        Write-Host "The new version did not start and the database is unchanged ($postRevision). Putting the previous program back ..."
        Invoke-Quiet { docker tag $preImage backend:latest }
        Invoke-Quiet { docker compose -f compose.yml up -d --no-build --force-recreate backend 2>&1 | Out-Null }
        if (Wait-BackendHealthy 4) {
            # Patch 437: start anything a failed restart left stopped (the HTTPS proxy).
            Invoke-Quiet { docker compose -f compose.yml up -d --no-build 2>&1 | Out-Null }
            Finish "rolled_back" $false "Version $short did not start. The previous version was put back and the data was not changed. The developers need to look at backups\auto-update.log." $target 1
        }
    }
    # Patch 433: the database WAS changed. The new image takes it back first, with the program stopped (a
    # restarting one would upgrade it again). app.rollback_cli refuses unless nothing can be lost.
    if ($preImage -and $preRevision -and $postRevision -and $postRevision -ne $preRevision) {
        Write-Host "The new version did not start and had changed the database ($preRevision to $postRevision). Trying to take that change back ..."
        Invoke-Quiet { docker compose -f compose.yml stop backend 2>&1 | Out-Null }
        Invoke-Quiet { docker compose -f compose.yml run --rm --no-deps -T --entrypoint python backend -m app.rollback_cli $preRevision 2>&1 | ForEach-Object { Write-Host "$_" } }
        $undone = ($LASTEXITCODE -eq 0) -and ((Get-DbRevision) -eq $preRevision)
        if ($undone) {
            Invoke-Quiet { docker tag $preImage backend:latest }
            Invoke-Quiet { docker compose -f compose.yml up -d --no-build --force-recreate backend 2>&1 | Out-Null }
            if (Wait-BackendHealthy 4) {
                Invoke-Quiet { docker compose -f compose.yml up -d --no-build 2>&1 | Out-Null }
                Finish "rolled_back" $false "Version $short did not start. The previous version was put back and the database change was undone; no records were lost. The developers need to look at backups\auto-update.log." $target 1
            }
        } else {
            # Nothing was taken back: leave the new version running (or retrying) as before this attempt.
            Invoke-Quiet { docker compose -f compose.yml up -d --no-build backend 2>&1 | Out-Null }
        }
    }
    Finish "failed" $false "Version $short did not start and could not be undone automatically. Your data is safe: an encrypted backup was made first (backups\). Tell the developers at once; see backups\auto-update.log." $target 1
} catch {
    Finish "failed" $false "Unexpected error: $($_.Exception.Message)" "" 1
}
