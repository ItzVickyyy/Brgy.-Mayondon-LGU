#!/usr/bin/env bash
# Checks the PowerShell scripts without Windows (needs pwsh and git; CI has both):
#   1. every scripts/*.ps1 parses;
#   2. scripts/update.ps1 behaves as decisions 75 and 76 say, run against a fake "docker"
#      and a throw-away Git project: the running program is saved as backend:previous only
#      when healthy, unnamed images are pruned only after a healthy update, and a failed
#      update prints the no-internet way back only when backend:previous exists.
#   3. scripts/ensure-data-key.ps1 (patch 213): adds the key once, keeps CRLF, never changes an
#      existing key and never prints it.
#   4-5. enable-https.ps1 (patches 220, 238); 6. status.ps1 watcher lines (patch 414).
#   6b. status.ps1 update-token and GitHub-refusal lines (patch 429).
#   6c. status.ps1 package-token and downloaded-or-built lines (patch 431).
#   7. check-release.ps1 (patch 423) against a throw-away Git project.
# Run from anywhere inside the clone:  bash scripts/test-office-scripts.sh
# Exit code 0 = good, 1 = problem.
set -eu
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
check() { if [ "$2" = ok ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

# --- 1. syntax
bad=$(pwsh -NoProfile -Command '
  foreach ($f in Get-ChildItem -Path "'"$root"'/scripts/*.ps1") {
    $t = $null; $e = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$t, [ref]$e)
    foreach ($x in $e) { "$($f.Name):$($x.Extent.StartLineNumber): $($x.Message)" }
  }')
if [ -z "$bad" ]; then check "all scripts/*.ps1 parse" ok; else echo "$bad"; check "all scripts/*.ps1 parse" bad; fi

# --- 2. update.ps1 against a fake docker
git init -q --bare -b main "$tmp/origin.git"
git clone -q "$tmp/origin.git" "$tmp/proj" 2>/dev/null
cd "$tmp/proj"
git checkout -q -b main 2>/dev/null || true
git config user.email t@example.com; git config user.name test
mkdir scripts
cp "$root/scripts/update.ps1" scripts/
echo 'services: {}' > compose.yml
echo 'exit 0' > scripts/scheduled-backup.ps1
echo '.env' > .gitignore
echo 'x=1' > .env
git add -A; git commit -qm one; git push -q -u origin main
first=$(git rev-parse HEAD)
git clone -q "$tmp/origin.git" "$tmp/other" 2>/dev/null
(cd "$tmp/other" && git config user.email t@example.com && git config user.name test \
  && echo 2 > f.txt && git add f.txt && git commit -qm two && git push -q origin main)

mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'FAKE'
#!/bin/sh
echo "docker $*" >> "$FAKE_LOG"
case "$*" in
  "info") exit 0 ;;
  "compose -f compose.yml ps -q backend") echo cid123 ;;
  "inspect --format {{.State.Health.Status}} cid123") echo "${FAKE_HEALTH:-healthy}" ;;
  "image inspect backend:latest") exit 0 ;;
  "image inspect backend:previous") [ "${FAKE_PREVIOUS:-yes}" = yes ] && exit 0 || exit 1 ;;
  "compose -f compose.yml logs backend --tail 500")
    if [ -n "${FAKE_STOP:-}" ]; then echo "[migrate] STOP the database is newer"; else echo "[migrate] up to date"; fi ;;
esac
exit 0
FAKE
chmod +x "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH" FAKE_LOG="$tmp/calls.log"

run_update() { # env settings are passed by the caller
  git -C "$tmp/proj" reset -q --hard "$first"
  : > "$FAKE_LOG"
  (cd "$tmp/proj" && timeout 60 pwsh -NoProfile -File scripts/update.ps1 > "$tmp/out.txt" 2>&1) || true
}

# a healthy program is updated: previous saved, old images pruned, success reported
FAKE_HEALTH=healthy run_update
grep -q "docker tag backend:latest backend:previous" "$FAKE_LOG" && a=ok || a=bad; check "healthy program is saved as backend:previous" $a
grep -q "docker image prune -f" "$FAKE_LOG" && a=ok || a=bad; check "unnamed images are pruned after a healthy update" $a
grep -q "UPDATE DONE" "$tmp/out.txt" && a=ok || a=bad; check "a healthy update reports success" $a

# the running program is not healthy: backend:previous must not be overwritten
FAKE_HEALTH=unhealthy FAKE_STOP=1 run_update
grep -q "backend:previous" "$FAKE_LOG" && a=bad || a=ok; check "an unhealthy program is not saved as backend:previous" $a

# the update fails and backend:previous exists: no prune, quick way back printed
# (patch 428: a failed start is a program that never becomes healthy; a healthy one is not checked for STOP any more)
FAKE_HEALTH=unhealthy FAKE_STOP=1 MAYONDON_WAIT_FACTOR=0.02 run_update
grep -q "docker image prune" "$FAKE_LOG" && a=bad || a=ok; check "no pruning after a failed update" $a
grep -q "docker tag backend:previous backend:latest" "$tmp/out.txt" && a=ok || a=bad; check "failed update prints the no-internet way back" $a
grep -q "up -d --no-build --force-recreate backend" "$tmp/out.txt" && a=ok || a=bad; check "failed update prints the restart command" $a

# the update fails and there is no backend:previous: the rebuild instruction is printed
FAKE_HEALTH=unhealthy FAKE_STOP=1 FAKE_PREVIOUS=no MAYONDON_WAIT_FACTOR=0.02 run_update
grep -q "build backend    (needs internet" "$tmp/out.txt" && a=ok || a=bad; check "without backend:previous the rebuild is printed" $a

# --- 3. ensure-data-key.ps1 (patch 213)
ek="$tmp/ek"; mkdir "$ek"
printf 'A=1\r\n# DATA_ENCRYPTION_KEY=\r\nZ=2\r\n' > "$ek/.env"
out=$(pwsh -NoProfile -File "$root/scripts/ensure-data-key.ps1" -EnvFile "$ek/.env" 2>&1) || true
key=$(grep '^DATA_ENCRYPTION_KEY=' "$ek/.env" | tr -d '\r' | cut -d= -f2)
[ ${#key} -ge 32 ] && a=ok || a=bad; check "ensure-data-key adds a key of at least 32 characters" $a
grep -q 'Z=2' "$ek/.env" && [ "$(grep -c DATA_ENCRYPTION_KEY "$ek/.env")" = 1 ] && a=ok || a=bad; check "ensure-data-key replaces the commented line and keeps the rest" $a
grep -q $'^A=1\r$' "$ek/.env" && a=ok || a=bad; check "ensure-data-key keeps Windows line ends" $a
echo "$out" | grep -q "$key" && a=bad || a=ok; check "ensure-data-key never prints the key" $a
pwsh -NoProfile -File "$root/scripts/ensure-data-key.ps1" -EnvFile "$ek/.env" >/dev/null 2>&1 || true
[ "$(grep '^DATA_ENCRYPTION_KEY=' "$ek/.env" | tr -d '\r' | cut -d= -f2)" = "$key" ] && a=ok || a=bad; check "ensure-data-key leaves an existing key alone" $a
pwsh -NoProfile -File "$root/scripts/ensure-data-key.ps1" -EnvFile "$ek/missing" >/dev/null 2>&1 && a=bad || a=ok; check "ensure-data-key stops without a .env" $a

# --- 4. enable-https.ps1 (patch 220)
eh="$tmp/eh"; mkdir "$eh"
printf 'A=1\r\nCOMPOSE_FILE=compose.yml\r\n# APP_BIND=0.0.0.0\r\nSECRET_KEY=keepme\r\n' > "$eh/.env"
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env" -EnvOnly -HttpsHost 192.168.1.10 >/dev/null 2>&1 || true
grep -q $'^COMPOSE_PROFILES=https\r$' "$eh/.env" && grep -q $'^HTTPS_HOST=192.168.1.10\r$' "$eh/.env" && a=ok || a=bad; check "enable-https sets the profile and the address, keeping Windows line ends" $a
grep -q $'^APP_BIND=127.0.0.1\r$' "$eh/.env" && grep -q $'^FORWARDED_ALLOW_IPS=\*\r$' "$eh/.env" && a=ok || a=bad; check "enable-https binds plain HTTP to this computer and trusts the proxy" $a
[ "$(grep -c '^APP_BIND' "$eh/.env")" = 1 ] && grep -q 'SECRET_KEY=keepme' "$eh/.env" && grep -q '^A=1' "$eh/.env" && a=ok || a=bad; check "enable-https replaces the commented line and leaves everything else" $a
[ "$(ls "$eh"/.env.before-https-* 2>/dev/null | wc -l)" = 1 ] && a=ok || a=bad; check "enable-https saves the old .env first" $a
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env" -EnvOnly -HttpsHost 192.168.1.10 >/dev/null 2>&1 || true
[ "$(ls "$eh"/.env.before-https-* | wc -l)" = 1 ] && a=ok || a=bad; check "enable-https run again changes nothing and saves no second copy" $a
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env" -EnvOnly -HttpsHost 'bad host;x' >/dev/null 2>&1 && a=bad || a=ok; check "enable-https refuses an address with odd characters" $a
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env" -EnvOnly -HttpsHost '192.168.1.10,192.168.1.11' >/dev/null 2>&1 && a=bad || a=ok; check "enable-https refuses two number addresses" $a
cp "$eh/.env" "$eh/env.one"
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/env.one" -EnvOnly -HttpsHost '192.168.1.10,mayondon.test' >/dev/null 2>&1 || true
grep -q $'^HTTPS_HOST=192.168.1.10,mayondon.test\r$' "$eh/env.one" && a=ok || a=bad; check "enable-https accepts a number and a name" $a
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env" -EnvOnly -Off >/dev/null 2>&1 || true
grep -q $'^APP_BIND=0.0.0.0\r$' "$eh/.env" && grep -q $'^COMPOSE_PROFILES=\r$' "$eh/.env" && grep -q 'SECRET_KEY=keepme' "$eh/.env" && a=ok || a=bad; check "enable-https -Off goes back to plain HTTP" $a
pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/missing" -EnvOnly >/dev/null 2>&1 && a=bad || a=ok; check "enable-https stops without a .env" $a

# --- 5. enable-https.ps1 restart retry (patch 238): a failed "up -d" stops the backend, waits, tries once more
mkdir "$tmp/eb"
cat > "$tmp/eb/docker" <<'FAKE'
#!/bin/sh
echo "docker $*" >> "$FAKE_LOG"
case "$*" in
  "compose -f compose.yml up -d")
    n=$(cat "$FAKE_COUNT" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "$FAKE_COUNT"
    [ "$n" -le "${FAKE_UP_FAILS:-0}" ] && exit 1 ;;
esac
exit 0
FAKE
chmod +x "$tmp/eb/docker"
printf 'A=1\r\nCOMPOSE_FILE=compose.yml\r\nSECRET_KEY=keepme\r\n' > "$eh/.env2"
export MAYONDON_RETRY_SECONDS=0
rm -f "$tmp/eb.log" "$tmp/eb.count"
PATH="$tmp/eb:$PATH" FAKE_LOG="$tmp/eb.log" FAKE_COUNT="$tmp/eb.count" FAKE_UP_FAILS=1 pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env2" -Off >/dev/null 2>&1 && a=ok || a=bad
check "enable-https retries once when the first restart fails, and then succeeds" $a
[ "$(grep -c 'up -d' "$tmp/eb.log")" = 2 ] && grep -q 'stop backend' "$tmp/eb.log" && a=ok || a=bad
check "enable-https stops the backend before the retry (and never runs down)" $a
rm -f "$tmp/eb.log" "$tmp/eb.count"
out=$(PATH="$tmp/eb:$PATH" FAKE_LOG="$tmp/eb.log" FAKE_COUNT="$tmp/eb.count" FAKE_UP_FAILS=9 pwsh -NoProfile -File "$root/scripts/enable-https.ps1" -EnvFile "$eh/.env2" -Off 2>&1) && a=bad || a=ok
check "enable-https gives up after one retry" $a
[ "$(grep -c 'up -d' "$tmp/eb.log")" = 2 ] && echo "$out" | grep -q 'Way back' && ! grep -q ' down' "$tmp/eb.log" && a=ok || a=bad
check "enable-https prints the way back and never runs down" $a
unset MAYONDON_RETRY_SECONDS


# --- 6. status.ps1: update watcher heartbeat and last look at GitHub (patch 414)
# A fake installed copy (no .git); the Windows-only cmdlets are stubbed. The point of the lines is that a
# dead watcher or a GitHub that has not answered for a long time can never look healthy.
st="$tmp/status-case"; mkdir -p "$st"
cat > "$tmp/status-case.ps1" <<'CASE'
param([string]$Dir, [string]$Hb, [string]$State, [int]$StateAge, [string]$Task, [string]$Script)
New-Item -ItemType Directory -Force "$Dir/scripts", "$Dir/backups" | Out-Null
Copy-Item $Script "$Dir/scripts/status.ps1" -Force
Remove-Item "$Dir/backups/update-watcher.json", "$Dir/backups/update-state.json" -ErrorAction SilentlyContinue
if ($Hb -ne "none") {
    ([ordered]@{ alive_at = (Get-Date).AddMinutes(-[double]$Hb).ToString("o"); night_from = "17:00,01:00,09:00"; night_hours = 3 } | ConvertTo-Json) | Set-Content "$Dir/backups/update-watcher.json" -Encoding UTF8
}
if ($State -ne "none") {
    ([ordered]@{ checked_at = (Get-Date).AddMinutes(-$StateAge).ToString("o"); state = $State; installed = "d83c516"; target = "58116a7"; message = "Test message." } | ConvertTo-Json) | Set-Content "$Dir/backups/update-state.json" -Encoding UTF8
}
$env:FAKE_TASK_STATE = if ($Task -eq "none") { "" } else { $Task }
function Get-ScheduledTask { [CmdletBinding()] param($TaskName) if ($env:FAKE_TASK_STATE) { [pscustomobject]@{ State = $env:FAKE_TASK_STATE } } }
function Get-NetConnectionProfile { [CmdletBinding()] param() @() }
& "$Dir/scripts/status.ps1" 2>&1 | Out-String -Width 400 | ForEach-Object { $_ -split "`r?`n" } | Where-Object { $_ -match "watcher|GitHub" }
CASE
statuscase() { pwsh -NoProfile -File "$tmp/status-case.ps1" "$st" "$1" "$2" "$3" "$4" "$root/scripts/status.ps1" 2>&1; }
out=$(statuscase 0.2 up_to_date 4 Running)
echo "$out" | grep -q "OK       Update watcher is running" && echo "$out" | grep -q "OK       Last look at GitHub: 4 min ago" && a=ok || a=bad
check "status.ps1: a live watcher and a recent check are OK" $a
out=$(statuscase 40 up_to_date 4 Ready)
echo "$out" | grep -q "WARNING  Update watcher is NOT running" && echo "$out" | grep -q "The task is Ready" && a=ok || a=bad
check "status.ps1: a watcher with an old heartbeat is a WARNING and names the task state" $a
out=$(statuscase 40 up_to_date 4 Running)
echo "$out" | grep -q "do not start a second copy" && a=ok || a=bad
check "status.ps1: a Running task without a heartbeat says so" $a
out=$(statuscase none none 0 none)
echo "$out" | grep -q "never written a heartbeat" && echo "$out" | grep -q "No look at GitHub is recorded" && a=ok || a=bad
check "status.ps1: no heartbeat and no state file are both WARNINGs" $a
out=$(statuscase 8 up_to_date 4 Ready)
echo "$out" | grep -q "WARNING  Update watcher: last heartbeat 8 min ago" && a=ok || a=bad
check "status.ps1: a heartbeat a few minutes old is a softer WARNING" $a
out=$(statuscase 0.2 up_to_date 120 Running)
echo "$out" | grep -q "WARNING  Last look at GitHub: 2 h ago" && a=ok || a=bad
check "status.ps1: a GitHub check older than 45 minutes is a WARNING even with a live watcher" $a
out=$(statuscase 30 updating 3 Running)
echo "$out" | grep -q "OK       Update watcher is busy installing" && a=ok || a=bad
check "status.ps1: no heartbeat during an install is not a false alarm" $a
out=$(statuscase 0.2 updating 90 Running)
echo "$out" | grep -q "PROBLEM  Last look at GitHub" && echo "$out" | grep -q "never reported back" && a=ok || a=bad
check "status.ps1: an update that never finished is a PROBLEM" $a
out=$(statuscase 0.2 failed 7 Running)
echo "$out" | grep -q "PROBLEM  Last look at GitHub: 7 min ago.*FAILED" && a=ok || a=bad
check "status.ps1: a failed state is a PROBLEM" $a
out=$(statuscase 0.2 available 7 Running)
echo "$out" | grep -q "OK       Last look at GitHub.*newer version is ready.*17:00, 01:00, 09:00" && a=ok || a=bad
check "status.ps1: an available version names the update times" $a

# --- 6b. status.ps1: update token and "GitHub did not let the updater in" lines (patch 429)
cat > "$tmp/status-token.ps1" <<'CASE'
param([string]$Dir, [string]$Token, [string]$Days, [string]$Block, [string]$Script)
Remove-Item -Recurse -Force "$Dir" -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$Dir/scripts", "$Dir/backups", "$Dir/tok" | Out-Null
Copy-Item $Script "$Dir/scripts/status.ps1" -Force
$env:MAYONDON_TOKEN_DIR = "$Dir/tok"
if ($Token -eq "file") { Set-Content "$Dir/tok/update-token.dat" "x" }
if ($Days -ne "none") {
    # "past3" = three days ago (a leading minus would be read as a parameter name)
    $offset = if ($Days -like "past*") { -[double]$Days.Substring(4) } else { [double]$Days }
    ([ordered]@{ kind = "source"; set_at = (Get-Date).ToString("o"); expires = (Get-Date).AddDays($offset).ToString("yyyy-MM-dd") } | ConvertTo-Json) | Set-Content "$Dir/backups/update-token-info.json" -Encoding UTF8
}
if ($Block -ne "none") {
    $until = if ($Block -eq "backoff") { (Get-Date).AddMinutes(30).ToString("o") } elseif ($Block -eq "oldbackoff") { (Get-Date).AddMinutes(-5).ToString("o") } else { "" }
    $kind = if ($Block -eq "oldbackoff") { "backoff" } else { $Block }
    ([ordered]@{ kind = $kind; at = (Get-Date).ToString("o"); http = 403; until = $until; message = "Test block message." } | ConvertTo-Json) | Set-Content "$Dir/backups/update-github-block.json" -Encoding UTF8
}
function Get-ScheduledTask { [CmdletBinding()] param($TaskName) [pscustomobject]@{ State = "Running" } }
function Get-NetConnectionProfile { [CmdletBinding()] param() @() }
& "$Dir/scripts/status.ps1" 2>&1 | Out-String -Width 400 | ForEach-Object { $_ -split "`r?`n" } | Where-Object { $_ -match "token|GitHub access|GitHub did not" }
CASE
tokcase() { pwsh -NoProfile -File "$tmp/status-token.ps1" "$tmp/status-tok" "$1" "$2" "$3" "$root/scripts/status.ps1" 2>&1; }
out=$(tokcase none none none)
echo "$out" | grep -q "OK       Update token: none set" && a=ok || a=bad
check "status.ps1: no token and no note is OK and says it is only needed for a private repository" $a
out=$(tokcase file 90 none)
echo "$out" | grep -q "OK       Update token: set, expires on .* (9[0-9] days left)" && a=ok || a=bad
check "status.ps1: a token with 90 days left is OK and names the day" $a
out=$(tokcase file 10 none)
echo "$out" | grep -q "WARNING  Update token: set, expires on .* (10 days left)" && a=ok || a=bad
check "status.ps1: a token with 10 days left is a WARNING" $a
out=$(tokcase file 30 none)
echo "$out" | grep -q "WARNING  Update token: set, expires on .* (30 days left)" && a=ok || a=bad
check "status.ps1: 30 days left is already a WARNING" $a
out=$(tokcase file past3 none)
echo "$out" | grep -q "PROBLEM  Update token: it EXPIRED on" && a=ok || a=bad
check "status.ps1: an expired token is a PROBLEM" $a
out=$(tokcase file none none)
echo "$out" | grep -q "WARNING  Update token: set, but no expiry day is recorded" && a=ok || a=bad
check "status.ps1: a token without an expiry day is a WARNING" $a
out=$(tokcase none 60 none)
echo "$out" | grep -q "WARNING  Update token: an expiry note exists but this Windows user" && a=ok || a=bad
check "status.ps1: an expiry note without a token file for this Windows user is a WARNING" $a
out=$(tokcase none none backoff)
echo "$out" | grep -q "WARNING  GitHub access is paused until .*Test block message" && a=ok || a=bad
check "status.ps1: a pause after a rate limit is a WARNING with its reason" $a
out=$(tokcase none none oldbackoff)
echo "$out" | grep -q "GitHub access is paused" && a=bad || a=ok
check "status.ps1: a pause that has ended is not shown" $a
out=$(tokcase none none refused)
echo "$out" | grep -q "PROBLEM  GitHub did not let the updater in.*Test block message" && a=ok || a=bad
check "status.ps1: a refusal that needs a person is a PROBLEM" $a
out=$(tokcase file 60 token_refused)
echo "$out" | grep -q "WARNING  Update token.*Test block message" && a=ok || a=bad
check "status.ps1: a refused token with a public repository is a WARNING" $a

# --- 6c. status.ps1: package token and where the last update got the program (patch 431)
pkgcase() { # usage: pkgcase <days left or none> <last-image json or none>
  rm -rf "$tmp/status-pkg"; mkdir -p "$tmp/status-pkg/scripts" "$tmp/status-pkg/backups" "$tmp/status-pkg/tok"
  cp "$root/scripts/status.ps1" "$tmp/status-pkg/scripts/"
  if [ "$1" != none ]; then
    echo x > "$tmp/status-pkg/tok/package-token.dat"
    printf '{"expires":"%s"}' "$(date -d "$1 days" +%Y-%m-%d)" > "$tmp/status-pkg/backups/package-token-info.json"
  fi
  [ "$2" = none ] || printf '%s' "$2" > "$tmp/status-pkg/backups/last-image.json"
  MAYONDON_TOKEN_DIR="$tmp/status-pkg/tok" pwsh -NoProfile -Command "
    function Get-ScheduledTask { [CmdletBinding()] param(\$TaskName) [pscustomobject]@{ State = 'Running' } }
    function Get-NetConnectionProfile { [CmdletBinding()] param() @() }
    & '$tmp/status-pkg/scripts/status.ps1' 2>&1 | Out-String -Width 400" | grep -E "Package token|Last update:" || true
}
out=$(pkgcase none none)
echo "$out" | grep -q "OK       Package token: none set" && a=ok || a=bad; check "status.ps1: no package token is OK" $a
out=$(pkgcase +90 '{"result":"pulled","reason":""}')
echo "$out" | grep -q "OK       Package token: set" && echo "$out" | grep -q "OK       Last update: the program image was downloaded" && a=ok || a=bad; check "status.ps1: a good token and a download are OK" $a
out=$(pkgcase +10 '{"result":"built","reason":"Test reason"}')
echo "$out" | grep -q "WARNING  Package token" && echo "$out" | grep -q "WARNING  Last update: .*because Test reason" && a=ok || a=bad; check "status.ps1: a token near its end and a fallback build are WARNINGs" $a
out=$(pkgcase -3 none)
echo "$out" | grep -q "PROBLEM  Package token: it EXPIRED" && a=ok || a=bad; check "status.ps1: an expired package token is a PROBLEM" $a

# --- 6d. status.ps1: the release number beside the installed commit (patch 435)
sha=3333333333333333333333333333333333333333
rn="$tmp/status-rel"; mkdir -p "$rn/scripts" "$rn/frontend/src/config"
cp "$root/scripts/status.ps1" "$rn/scripts/"
printf '{"full":"%s"}' "$sha" > "$rn/frontend/build-info.json"
echo '{"unreleased":[],"releases":[{"version":"9.8.7"},{"version":"9.8.6"}]}' > "$rn/frontend/src/config/releases.json"
relline() { pwsh -NoProfile -Command "
    function Get-ScheduledTask { [CmdletBinding()] param(\$TaskName) }
    function Get-NetConnectionProfile { [CmdletBinding()] param() @() }
    & '$rn/scripts/status.ps1' 2>&1 | Out-String -Width 400" | grep "Installed files:" || true; }
relline | grep -q "version 3333333, release 9.8.7" && a=ok || a=bad
check "status.ps1: the installed line names the release number" $a
echo 4444444444444444444444444444444444444444 > "$rn/.installed-commit"
out=$(relline); echo "$out" | grep -q "version 4444444" && ! echo "$out" | grep -q "release 9" && a=ok || a=bad
check "status.ps1: no release number when the files belong to another commit" $a

# --- 6e. test channel (patch 440): register-update-task.ps1 -TestChannel and the Check-Mayondon warning
out=$(statuscase 0.2 up_to_date 4 Running)
echo "$out" | grep -q "TEST channel" && a=bad || a=ok
check "status.ps1: no channel file, no test-channel warning" $a
printf '{"ref":"master","test":true}' > "$st/backups/update-channel.json"
out=$(statuscase 0.2 up_to_date 4 Running)
echo "$out" | grep -q "WARNING  TEST channel: this computer takes every new version of GitHub branch 'master'" && a=ok || a=bad
check "status.ps1: a computer on the test channel is a WARNING" $a
printf '{"ref":"Production","test":false}' > "$st/backups/update-channel.json"
out=$(statuscase 0.2 up_to_date 4 Running)
echo "$out" | grep -q "TEST channel" && a=bad || a=ok
check "status.ps1: a channel file naming Production is not a warning" $a
rm -f "$st/backups/update-channel.json"
reg="$tmp/reg"; rm -rf "$reg"; mkdir -p "$reg/scripts"
cp "$root/scripts/register-update-task.ps1" "$reg/scripts/"
cat > "$tmp/reg-case.ps1" <<'CASE'
param([string]$Dir)
$rest = @($args); $env:SystemRoot = "/tmp/fake-windows"; $env:USERDOMAIN = "PC"; $env:USERNAME = "test"
function Get-ScheduledTask { [CmdletBinding()] param($TaskName) }
function Stop-ScheduledTask { [CmdletBinding()] param($TaskName) }
function Start-ScheduledTask { [CmdletBinding()] param($TaskName) }
function Unregister-ScheduledTask { [CmdletBinding()] param($TaskName, $Confirm) }
function Get-CimInstance { [CmdletBinding()] param($ClassName, $Filter) }
function New-ScheduledTaskAction { [CmdletBinding()] param($Execute, $Argument, $WorkingDirectory) $global:regAction = $Argument; [pscustomobject]@{} }
function New-ScheduledTaskTrigger { [CmdletBinding()] param([switch]$AtLogOn, [switch]$Once, $User, $At, $RepetitionInterval) [pscustomobject]@{} }
function New-ScheduledTaskSettingsSet { [CmdletBinding()] param([switch]$StartWhenAvailable, $MultipleInstances, $ExecutionTimeLimit, $RestartCount, $RestartInterval, [switch]$AllowStartIfOnBatteries, [switch]$DontStopIfGoingOnBatteries) [pscustomobject]@{} }
function New-ScheduledTaskPrincipal { [CmdletBinding()] param($UserId, $LogonType) [pscustomobject]@{} }
function Register-ScheduledTask { [CmdletBinding()] param($TaskName, $Action, $Trigger, $Settings, $Principal, [switch]$Force) Set-Content -LiteralPath "$env:REG_OUT" -Value "REGISTERED with: $global:regAction" }
$ErrorActionPreference = "Stop"
try { Invoke-Expression ("& '$Dir/scripts/register-update-task.ps1' " + ($rest -join " ")) } catch { "REFUSED: $($_.Exception.Message)" }
CASE
touch "$reg/scripts/update-watcher.ps1" "$reg/scripts/auto-update.ps1"
regcase() { rm -f "$tmp/reg-out.txt"; REG_OUT="$tmp/reg-out.txt" pwsh -NoProfile -File "$tmp/reg-case.ps1" "$reg" "$@" 2>&1; cat "$tmp/reg-out.txt" 2>/dev/null || true; }
out=$(regcase -Ref master)
echo "$out" | grep -q "REFUSED: -Ref 'master' would install versions nobody has approved" && [ ! -e "$reg/backups/update-channel.json" ] && a=ok || { a=bad; echo "$out" | head -5; }
check "register-update-task.ps1: -Ref master without -TestChannel is refused" $a
out=$(regcase -TestChannel)
echo "$out" | grep -q 'REGISTERED with: .*-Ref "master"' && grep -q '"ref": *"master"' "$reg/backups/update-channel.json" && echo "$out" | grep -q "TEST CHANNEL" && a=ok || { a=bad; echo "$out" | head -8; }
check "register-update-task.ps1: -TestChannel follows master, writes the channel file and warns" $a
out=$(regcase -TestChannel -Ref develop)
echo "$out" | grep -q 'REGISTERED with: .*-Ref "develop"' && a=ok || { a=bad; echo "$out" | head -5; }
check "register-update-task.ps1: -TestChannel keeps an explicit -Ref" $a
out=$(regcase)
echo "$out" | grep -q 'REGISTERED with: .*-Ref "Production"' && [ ! -e "$reg/backups/update-channel.json" ] && a=ok || { a=bad; echo "$out" | head -5; }
check "register-update-task.ps1: registering normally goes back to Production and removes the channel file" $a

# --- 7. check-release.ps1
rel="$tmp/rel"
git init -q "$rel"
mkdir -p "$rel/frontend/src/config" "$rel/backend/app/alembic/versions"
g() { git -C "$rel" -c user.email=t@example.com -c user.name=t -c commit.gpgsign=false "$@"; }
# write_release <notes version> <package version> <unreleased JSON> <program text>
write_release() {
  printf '{"unreleased":%s,"releases":[{"version":"%s"}]}\n' "$3" "$1" > "$rel/frontend/src/config/releases.json"
  printf '{"version":"%s"}\n' "$2" > "$rel/frontend/package.json"
  printf '{ "workspaces": {\n "frontend": {\n  "name": "frontend",\n  "version": "%s"\n } } }\n' "$2" > "$rel/bun.lock"
  echo "$4" > "$rel/frontend/src/app.txt"
  g add -A; g commit -qm "$4"
}
relcheck() { (cd "$rel" && pwsh -NoProfile -File "$root/scripts/check-release.ps1" -Base released 2>&1); }
write_release 1.5.0 1.5.0 '[]' first
g branch released
out=$(relcheck) && a=ok || a=bad
check "check-release.ps1: nothing changed is ready" $a
write_release 1.6.0 1.6.0 '[]' second
echo x > "$rel/backend/app/alembic/versions/abc_new.py"; g add -A; g commit -qm migration
out=$(relcheck) && a=ok || a=bad
echo "$out" | grep -q "CHANGES THE DATABASE" || a=bad
check "check-release.ps1: a higher version is ready and a migration is warned about" $a
echo "$out" | grep -q "abc_new.py  \[NOT MARKED\]" && echo "$out" | grep -q "Decide for" && a=ok || a=bad
check "check-release.ps1: an unmarked migration is pointed out" $a
echo "rollback_safe = True" > "$rel/backend/app/alembic/versions/abc_new.py"; g add -A; g commit -qm marked
out=$(relcheck) && a=ok || a=bad
echo "$out" | grep -q "\[can be undone\]" || a=bad
echo "$out" | grep -q "Decide for" && a=bad
check "check-release.ps1: a migration marked safe is named as one that can be undone" $a
echo "rollback_safe = False" > "$rel/backend/app/alembic/versions/abc_new.py"; g add -A; g commit -qm unsafe
out=$(relcheck) && a=ok || a=bad
echo "$out" | grep -q "\[marked not safe to undo\]" || a=bad
check "check-release.ps1: a migration marked unsafe is named" $a
write_release 1.5.0 1.5.0 '[]' third
out=$(relcheck) && a=bad || a=ok
echo "$out" | grep -q "not higher than the released 1.5.0" || a=bad
check "check-release.ps1: a changed program needs a higher version" $a
write_release 1.7.0 1.6.0 '[{"text":"waiting"}]' fourth
out=$(relcheck) && a=bad || a=ok
echo "$out" | grep -q "Versions differ" || a=bad
echo "$out" | grep -q "1 note(s) still in 'unreleased'" || a=bad
check "check-release.ps1: differing versions and waiting notes are refused" $a
g branch -f released HEAD; g reset -q --hard HEAD~1
out=$(relcheck) && a=bad || a=ok
echo "$out" | grep -q "is not part of HEAD" || a=bad
check "check-release.ps1: a release branch that is ahead is refused" $a

[ $fail = 0 ] && echo "Office scripts OK." || echo "Office scripts have problems."
exit $fail
