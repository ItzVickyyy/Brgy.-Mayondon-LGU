#!/usr/bin/env bash
# Tests scripts/auto-update.ps1 end to end without Windows or GitHub (needs pwsh, python3):
# a fake GitHub (local web server), a fake "docker" that keeps the state of the program
# image and the database revision in files, and a fake "robocopy". Covers: a good update,
# a new version that does not start (put back when the database is unchanged, left alone
# when the database changed), already installed, a version that failed before, and
# -CheckOnly, the night-only rule (a run in the daytime only records that a version is waiting;
# -Now installs at any hour and uses up the Update button's request file) and
# update-watcher.ps1 (one pass: request, night, check) and, since patch 416, that a look at GitHub uses the
# plain Git address and makes no API request. Run from anywhere inside the clone:  bash scripts/test-auto-update.sh
# Exit code 0 = good, 1 = problem. Takes about a minute.
set -eu
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
server_pid=""
cleanup() { [ -n "$server_pid" ] && kill "$server_pid" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT
fail=0
check() { if [ "$2" = ok ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

OLD=1111111111111111111111111111111111111111
NEW=2222222222222222222222222222222222222222
REPO="Owner/Repo"

# ---- the fake GitHub: the approved commit, the comparison and the archive
mkdir -p "$tmp/base/scripts"
cp "$root"/scripts/*.ps1 "$tmp/base/scripts/"
# No real backup here. FAKE_BACKUP_SLEEP makes it slow and FAKE_BACKUP_FAIL makes it fail (patch 428 tests).
cat > "$tmp/base/scripts/scheduled-backup.ps1" <<'PS'
if ($env:FAKE_STATE) { Add-Content -LiteralPath "$env:FAKE_STATE/events.log" -Value "backup start" }
if ($env:FAKE_BACKUP_SLEEP) { Start-Sleep -Seconds ([int]$env:FAKE_BACKUP_SLEEP) }
if ($env:FAKE_STATE) { Add-Content -LiteralPath "$env:FAKE_STATE/events.log" -Value "backup end" }
if ($env:FAKE_BACKUP_FAIL) { Write-Host "fake backup failed"; exit 1 }
Write-Host "fake backup done"
exit 0
PS
echo 'services: {}' > "$tmp/base/compose.yml"
python3 - "$tmp" "$NEW" <<'PY'
import sys, zipfile, os
tmp, new = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(os.path.join(tmp, "release.zip"), "w") as z:
    for dirpath, _, files in os.walk(os.path.join(tmp, "base")):
        for f in files:
            full = os.path.join(dirpath, f)
            z.write(full, "repo-" + new + "/" + os.path.relpath(full, os.path.join(tmp, "base")))
    z.writestr("repo-" + new + "/NEW-VERSION.txt", "new")
    z.writestr("repo-" + new + "/frontend/build-info.json", '{"commit":"' + new[:7] + '","full":"' + new + '"}')
PY
cat > "$tmp/server.py" <<'PY'
import http.server, json, os, sys
tmp, old, new, repo = sys.argv[1:5]
def pkt(t): return ("%04x" % (len(t) + 4) + t).encode()
def adv(branches):
    # what GitHub's plain Git address (info/refs) lists: HEAD and the branches, with their commits
    body = b"001e# service=git-upload-pack\n0000" + pkt(new + " HEAD\0multi_ack thin-pack\n")
    for b in branches: body += pkt(new + " refs/heads/" + b + "\n")
    return body + b"0000"
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path
        open(f"{tmp}/requests.log", "a").write(p + "\n")
        if p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-on"):
            body, kind = adv(["Production", "master"]), "application/x-git-upload-pack-advertisement"
        elif p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-nobranch"):
            body, kind = adv(["master"]), "application/x-git-upload-pack-advertisement"
        elif p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-garbage"):
            body, kind = b"<html>not a Git answer</html>", "text/html"
        elif p == f"/repos/{repo}/commits/Production": body, kind = json.dumps({"sha": new}).encode(), "application/json"
        elif p.startswith(f"/repos/{repo}/compare/"): body, kind = json.dumps({"status": "ahead"}).encode(), "application/json"
        elif p == f"/{repo}/archive/{new}.zip": body, kind = open(f"{tmp}/release.zip", "rb").read(), "application/zip"
        else: self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(f"{tmp}/port", "w").write(str(s.server_address[1]))
s.serve_forever()
PY
python3 "$tmp/server.py" "$tmp" "$OLD" "$NEW" "$REPO" &
server_pid=$!
for _ in $(seq 1 50); do [ -s "$tmp/port" ] && break; sleep 0.1; done
base="http://127.0.0.1:$(cat "$tmp/port")"

# ---- the fake docker and robocopy
mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'FAKE'
#!/bin/sh
S="$FAKE_STATE"
echo "docker $*" >> "$S/calls.log"
latest=$(cat "$S/latest")
if [ "$1" = tag ]; then
  if [ "$3" = backend:latest ]; then echo "$2" > "$S/latest"; else echo "$latest" > "$S/previous"; fi
  exit 0
fi
case "$*" in
  "info") exit 0 ;;
  "compose -f compose.yml ps -q backend") echo cid ;;
  "inspect --format {{.State.Health.Status}} cid")
    if [ "$latest" = bad ]; then echo unhealthy
    elif [ -n "${FAKE_SLOWSTART:-}" ] && [ "$latest" = new ]; then
      n=$(cat "$S/inspects" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$S/inspects"
      if [ "$n" -le "$FAKE_SLOWSTART" ]; then echo starting; else echo healthy; fi
    else echo healthy; fi ;;
  "image inspect backend:latest --format {{.Id}}") echo "$latest" ;;
  "image inspect backend:latest") exit 0 ;;
  "image inspect backend:previous") [ -f "$S/previous" ] || exit 1 ;;
  "compose -f compose.yml up -d") echo up >> "$S/events.log" ;;
  "compose -f compose.yml build backend")
    echo build >> "$S/events.log"
    echo "Image backend:latest Building" >&2
    [ -n "${FAKE_BUILDFAIL:-}" ] && exit 1
    if [ -n "${FAKE_NEWBAD:-}" ]; then echo bad > "$S/latest"; else echo new > "$S/latest"; fi
    [ -n "${FAKE_DBCHANGE:-}" ] && echo rev2 > "$S/rev" ;;
  "compose -f compose.yml exec -T db psql"*) cat "$S/rev" ;;
  "compose -f compose.yml logs backend --tail 500")
    if [ "$latest" = bad ]; then echo "[migrate] STOP failed"; else echo "[migrate] up to date"; fi ;;
esac
exit 0
FAKE
cat > "$tmp/bin/robocopy" <<'FAKE'
#!/bin/sh
cp -a "$1"/. "$2"/
exit 1
FAKE
chmod +x "$tmp/bin/docker" "$tmp/bin/robocopy"
export PATH="$tmp/bin:$PATH" MAYONDON_WAIT_FACTOR=0.02

# ---- one run of auto-update.ps1 on a fresh "installed copy"
# usage: run <installed commit or none> [extra environment as NAME=value ...] -- [script arguments]
run() {
  inst=$1; shift
  rm -rf "$tmp/app" "$tmp/state"; mkdir -p "$tmp/app" "$tmp/state"
  cp -a "$tmp/base/." "$tmp/app/"; echo 'x=1' > "$tmp/app/.env"
  [ "$inst" = none ] || echo "$inst" > "$tmp/app/.installed-commit"
  # FAILED_SHA: a version an earlier run recorded as failed here
  if [ -n "${FAILED_SHA:-}" ]; then
    mkdir -p "$tmp/app/backups"; printf '{"result":"rolled_back","failed_sha":"%s"}' "$FAILED_SHA" > "$tmp/app/backups/last-autoupdate.json"
  fi
  # INFO_SHA: the commit written into frontend/build-info.json by the release archive
  if [ -n "${INFO_SHA:-}" ]; then
    mkdir -p "$tmp/app/frontend"; printf '{"commit":"x","full":"%s"}' "$INFO_SHA" > "$tmp/app/frontend/build-info.json"
  fi
  echo old > "$tmp/state/latest"; echo rev1 > "$tmp/state/rev"
  envs=()
  while [ "$1" != "--" ]; do envs+=("$1"); shift; done; shift
  # The clock stands at 02:30 (inside the 01:00 window of the default 17:00,01:00,09:00) unless a test sets CLOCK.
  (cd "$tmp/app" && env FAKE_STATE="$tmp/state" MAYONDON_CLOCK="${CLOCK:-2026-11-22T02:30:00}" "${envs[@]}" timeout 120 \
    pwsh -NoProfile -File scripts/auto-update.ps1 -Repo "$REPO" -ApiBase "$base" -ArchiveBase "$base" "$@" \
    > "$tmp/out.txt" 2>&1) && code=0 || code=$?
}
# usage: watch [extra environment ...] -- : one pass of update-watcher.ps1 on a fresh installed copy,
# started by the caller's run() setup (REQUEST=1 leaves an update-request.json first).
watch() {
  inst=$1; shift
  rm -rf "$tmp/app" "$tmp/state"; mkdir -p "$tmp/app/backups" "$tmp/state"
  cp -a "$tmp/base/." "$tmp/app/"; echo 'x=1' > "$tmp/app/.env"; echo "$inst" > "$tmp/app/.installed-commit"
  [ -z "${REQUEST:-}" ] || printf '{"requested_at":"now"}' > "$tmp/app/backups/update-request.json"
  echo old > "$tmp/state/latest"; echo rev1 > "$tmp/state/rev"
  (cd "$tmp/app" && env FAKE_STATE="$tmp/state" MAYONDON_CLOCK="${CLOCK:-2026-11-22T14:00:00}" timeout 180 \
    pwsh -NoProfile -File scripts/update-watcher.ps1 -Repo "$REPO" -ApiBase "$base" -ArchiveBase "$base" -Once \
    > "$tmp/out.txt" 2>&1) && code=0 || code=$?
}
statefield() { python3 -c "import json; print(json.load(open('$tmp/app/backups/update-state.json'))['$1'])" 2>/dev/null || echo none; }
result() { python3 -c "import json,sys; print(json.load(open('$tmp/app/backups/last-autoupdate.json'))['result'])" 2>/dev/null || echo none; }
state() { cat "$tmp/state/$1" 2>/dev/null || echo none; }

echo "-- a good update"
run $OLD A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
[ "$code" = 0 ] && a=ok || a=bad; check "exit code 0" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$NEW" ] && a=ok || a=bad; check "the new commit is recorded as installed" $a
[ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the new files were copied" $a
[ "$(state latest)" = new ] && a=ok || a=bad; check "the new program image is the running one" $a

# Patch 427: every step prints "[timing] <step>: <seconds> s" so backups\auto-update.log shows where the minutes go.
for step in download copy build backup "backup wait" restart health check "update.ps1" total "install total"; do
  grep -Eq "^\[timing\] $step: [0-9]+(\.[0-9])? s$" "$tmp/out.txt" && a=ok || a=bad; check "a timing line for: $step" $a
done

echo "-- patch 428: the safety backup runs while the program is built, and nothing restarts before it is done"
run $OLD FAKE_BACKUP_SLEEP=3 --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
ev=$(tr '\n' ',' < "$tmp/state/events.log")
# The backup is a separate process that takes a moment to start, so only the order of "build", "backup end" and "up" counts.
case "$ev" in "backup start,build,backup end,up,"|"build,backup start,backup end,up,") a=ok ;; *) a=bad; echo "      events: $ev" ;; esac
check "the build ran before the backup ended, and the restart came after it" $a
echo "-- patch 428: a failed backup stops the restart and puts the old program image back"
run $OLD FAKE_BACKUP_SLEEP=1 FAKE_BACKUP_FAIL=1 --
[ "$(result)" = failed ] && a=ok || a=bad; check "result is failed" $a
[ "$code" = 1 ] && a=ok || a=bad; check "exit code 1" $a
grep -qx "up" "$tmp/state/events.log" && a=bad || a=ok; check "the program was not restarted" $a
[ "$(state latest)" = old ] && a=ok || a=bad; check "backend:latest is the old image again (the built one is not left for a later start)" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$OLD" ] && a=ok || a=bad; check "the installed commit is still the old one" $a
grep -q "stopped before the program was changed" "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "it is reported as stopped before the program was changed" $a
echo "-- patch 428: the wait for a healthy program polls every 2 seconds, and a healthy start reads no log"
run $OLD FAKE_SLOWSTART=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
secs=$(sed -n 's/^\[timing\] health: \([0-9]*\)\.[0-9] s$/\1/p' "$tmp/out.txt" | head -1)
[ -n "$secs" ] && [ "$secs" -lt 4 ] && a=ok || { a=bad; echo "      health took: ${secs:-?} s"; }; check "the health wait took less than 4 s (one 2 s poll)" $a
run $OLD A=1 --
grep -q "logs backend" "$tmp/state/calls.log" && a=bad || a=ok; check "a healthy start did not read the program log" $a

echo "-- the new version does not start, the database is unchanged"
run $OLD FAKE_NEWBAD=1 --
[ "$(result)" = rolled_back ] && a=ok || a=bad; check "result is rolled_back" $a
[ "$code" = 1 ] && a=ok || a=bad; check "exit code 1" $a
[ "$(state latest)" = old ] && a=ok || a=bad; check "the previous program image was put back" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$OLD" ] && a=ok || a=bad; check "the installed commit is still the old one" $a
grep -q '"failed_sha": *"'$NEW'"' "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "the failed version is remembered" $a

echo "-- the new version does not start, the database was changed"
run $OLD FAKE_NEWBAD=1 FAKE_DBCHANGE=1 --
[ "$(result)" = failed ] && a=ok || a=bad; check "result is failed (not rolled back)" $a
[ "$(state latest)" = bad ] && a=ok || a=bad; check "nothing was put back over a changed database" $a

echo "-- already installed"
run $NEW A=1 --
[ "$(result)" = up_to_date ] && a=ok || a=bad; check "result is up_to_date" $a
grep -q "compose -f compose.yml build" "$tmp/state/calls.log" && a=bad || a=ok; check "nothing was built" $a

echo "-- no .installed-commit, but the release archive's own commit is the approved one"
INFO_SHA=$NEW run none A=1 --
[ "$(result)" = up_to_date ] && a=ok || a=bad; check "result is up_to_date" $a
grep -q "compose -f compose.yml build" "$tmp/state/calls.log" && a=bad || a=ok; check "nothing was built" $a

echo "-- no .installed-commit and an older commit in build-info.json"
INFO_SHA=$OLD run none A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a

echo "-- no .installed-commit, the failed version's files are in place"
FAILED_SHA=$NEW INFO_SHA=$NEW run none A=1 --
[ "$(result)" = skipped ] && a=ok || a=bad; check "it is skipped, not reported as installed" $a
grep -q "compose -f compose.yml build" "$tmp/state/calls.log" && a=bad || a=ok; check "nothing was built" $a

echo "-- -CheckOnly"
run $OLD A=1 -- -CheckOnly
grep -q "would_update\|Would update" "$tmp/out.txt" && a=ok || a=bad; check "it says what it would do" $a
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && [ "$(cat "$tmp/app/.installed-commit")" = "$OLD" ] && a=ok || a=bad; check "it changed nothing" $a

echo "-- -CheckOnly changes nothing, not even the state file; with -Record it writes only that"
run $OLD A=1 -- -CheckOnly
[ ! -e "$tmp/app/backups/update-state.json" ] && a=ok || a=bad; check "no state file without -Record" $a
run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && a=ok || a=bad; check "state is available" $a
[ "$(statefield target)" = "${NEW%"${NEW#???????}"}" ] && a=ok || a=bad; check "the new version is named" $a
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "nothing was installed" $a

echo "-- in the daytime nothing is installed, the version is recorded as waiting"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 --
[ "$(result)" = waiting_for_night ] && a=ok || a=bad; check "result is waiting_for_night" $a
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "nothing was installed" $a
grep -q "compose -f compose.yml build" "$tmp/state/calls.log" && a=bad || a=ok; check "nothing was built" $a
[ "$(statefield state)" = available ] && a=ok || a=bad; check "state is available" $a
[ "$code" = 0 ] && a=ok || a=bad; check "exit code 0" $a

echo "-- a single window of 02:00 + 3 h still works, and a window that crosses midnight works"
CLOCK=2026-11-22T04:59:00 run $OLD A=1 -- -NightFrom 02:00
[ "$(result)" = updated ] && a=ok || a=bad; check "04:59 is still inside 02:00 + 3 h" $a
[ "$(statefield state)" = up_to_date ] && a=ok || a=bad; check "state is up_to_date afterwards" $a
CLOCK=2026-11-22T05:00:00 run $OLD A=1 -- -NightFrom 02:00
[ "$(result)" = waiting_for_night ] && a=ok || a=bad; check "05:00 is outside it" $a
CLOCK=2026-11-22T00:30:00 run $OLD A=1 -- -NightFrom 23:00 -NightHours 3
[ "$(result)" = updated ] && a=ok || a=bad; check "00:30 is inside 23:00 + 3 h" $a

echo "-- the default is three windows a day: 17:00, 01:00 and 09:00 (3 h each)"
for t in 17:00:30 19:59:00 01:00:30 03:59:00 09:00:30 11:59:00; do
  CLOCK=2026-11-22T$t run $OLD A=1 --
  [ "$(result)" = updated ] && a=ok || a=bad; check "$t installs" $a
done
for t in 16:59:00 20:00:00 00:59:00 04:00:00 08:59:00 12:00:00 14:00:00; do
  CLOCK=2026-11-22T$t run $OLD A=1 --
  [ "$(result)" = waiting_for_night ] && a=ok || a=bad; check "$t only waits" $a
  [ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "$t installed nothing" $a
done
CLOCK=2026-11-22T10:00:00 run $OLD A=1 -- -NightFrom "17:00,01:00,09:00" -NightHours 1
[ "$(result)" = waiting_for_night ] && a=ok || a=bad; check "10:00 is outside a 1 h window from 09:00" $a
CLOCK=2026-11-22T10:00:00 run $OLD A=1 -- -NightFrom "20:00,not-a-time"
[ "$code" != 0 ] && a=ok || a=bad; check "a bad time list is refused" $a

echo "-- -Now installs in the daytime and uses up the request file"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -Now
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
[ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the new files were copied" $a

echo "-- the watcher: a request installs at once, even in the daytime"
REQUEST=1 watch $OLD --
[ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the update was installed" $a
[ ! -e "$tmp/app/backups/update-request.json" ] && a=ok || a=bad; check "the request file was used up" $a
[ -f "$tmp/app/backups/update-watcher.json" ] && a=ok || a=bad; check "the watcher wrote its heartbeat" $a

echo "-- patch 419: a second watcher does nothing while one holds the lock"
rm -f "$tmp/app/backups/update-watcher.json"
LOCK="$tmp/app/backups/update-watcher.lock" APP="$tmp/app" pwsh -NoProfile -Command '$h = [IO.File]::Open($env:LOCK, "OpenOrCreate", "ReadWrite", "None"); Set-Location $env:APP; pwsh -NoProfile -File scripts/update-watcher.ps1 -Once; $h.Close()' > "$tmp/second.txt" 2>&1
grep -q "already running" "$tmp/second.txt" && a=ok || a=bad; check "the second watcher says one is already running" $a
[ -f "$tmp/app/backups/update-watcher.json" ] && a=bad || a=ok; check "the second watcher wrote nothing" $a

echo "-- the watcher: with no request in the daytime it only checks"
watch $OLD --
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "nothing was installed" $a
[ "$(statefield state)" = available ] && a=ok || a=bad; check "state is available" $a

echo "-- the watcher: in each of the three daily windows it installs without a request"
for t in 17:10:00 01:10:00 09:10:00; do
  CLOCK=2026-11-22T$t watch $OLD --
  [ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "$t: the update was installed" $a
  [ "$(statefield state)" = up_to_date ] && a=ok || a=bad; check "$t: state is up_to_date" $a
done
CLOCK=2026-11-22T12:30:00 watch $OLD --
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "12:30 (between windows) installs nothing" $a
[ "$(statefield state)" = available ] && a=ok || a=bad; check "12:30 state is available" $a

echo "-- patch 412: the watcher looks at GitHub every 15 minutes by default"
grep -q 'CheckEveryMinutes = 15,' "$root/scripts/update-watcher.ps1" && a=ok || a=bad; check "the default interval is 15 minutes" $a
grep -q "check every 15 min" "$tmp/app/backups/update-watcher.log" && a=ok || a=bad; check "the running watcher reports it in its log" $a

echo "-- patch 404: a build that fails half way (new files copied) is not mistaken for up to date"
INFO_SHA=$OLD run none FAKE_BUILDFAIL=1 --
[ "$(result)" = failed ] && a=ok || a=bad; check "the failed build is reported as failed" $a
[ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the new files are in place (as in the real failure)" $a
[ "$(cat "$tmp/app/.installed-commit" 2>/dev/null)" = "$OLD" ] && a=ok || a=bad; check "the installed commit is still the old one" $a
[ "$(state latest)" = old ] && a=ok || a=bad; check "the old program image is still the running one" $a
# the run was cut off before it wrote its status: the next run must still see an update
rm -f "$tmp/app/backups/last-autoupdate.json"
(cd "$tmp/app" && env FAKE_STATE="$tmp/state" MAYONDON_CLOCK=2026-11-22T02:30:00 timeout 120 \
  pwsh -NoProfile -File scripts/auto-update.ps1 -Repo "$REPO" -ApiBase "$base" -ArchiveBase "$base" \
  > "$tmp/out.txt" 2>&1) && code=0 || code=$?
[ "$(result)" = updated ] && a=ok || a=bad; check "the rerun installs the version instead of reporting up_to_date" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$NEW" ] && a=ok || a=bad; check "the new commit is recorded after the good rerun" $a

echo "-- patch 404: the same for a manual update (update.ps1 -From)"
mkdir -p "$tmp/newsrc"; rm -rf "$tmp/newsrc"; mkdir -p "$tmp/newsrc"
cp -a "$tmp/base/." "$tmp/newsrc/"; echo new > "$tmp/newsrc/NEW-VERSION.txt"
mkdir -p "$tmp/newsrc/frontend"; printf '{"commit":"x","full":"%s"}' "$NEW" > "$tmp/newsrc/frontend/build-info.json"
manual() {
  rm -rf "$tmp/app" "$tmp/state"; mkdir -p "$tmp/app/frontend" "$tmp/state"
  cp -a "$tmp/base/." "$tmp/app/"; echo 'x=1' > "$tmp/app/.env"
  printf '{"commit":"x","full":"%s"}' "$OLD" > "$tmp/app/frontend/build-info.json"
  echo old > "$tmp/state/latest"; echo rev1 > "$tmp/state/rev"
  (cd "$tmp/app" && env FAKE_STATE="$tmp/state" "$@" timeout 120 \
    pwsh -NoProfile -File scripts/update.ps1 -From "$tmp/newsrc" > "$tmp/out.txt" 2>&1) && code=0 || code=$?
}
manual FAKE_BUILDFAIL=1
[ "$code" != 0 ] && a=ok || a=bad; check "a failed build stops the manual update" $a
[ "$(cat "$tmp/app/.installed-commit" 2>/dev/null)" = "$OLD" ] && a=ok || a=bad; check "the old commit is kept as the installed one" $a
manual A=1
[ "$code" = 0 ] && a=ok || a=bad; check "a good manual update succeeds" $a
[ "$(cat "$tmp/app/.installed-commit" 2>/dev/null)" = "$NEW" ] && a=ok || a=bad; check "the new commit is recorded after a healthy manual update" $a

echo "-- patch 404: the watcher keeps the update running while Docker writes progress to stderr"
grep -q 'ErrorActionPreference = "Continue"' "$root/scripts/update-watcher.ps1" && a=ok || a=bad; check "Invoke-AutoUpdate is not stopped by stderr lines" $a
REQUEST=1 watch $OLD --
[ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the request install ran to the end" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$NEW" ] && a=ok || a=bad; check "and the new commit is recorded" $a
grep -q "error:" "$tmp/app/backups/update-watcher.log" && a=bad || a=ok; check "the watcher log has no error line" $a

echo "-- patch 416: the look at GitHub uses the plain Git address, not the rate-limited API"
touch "$tmp/refs-on"
rm -f "$tmp/requests.log"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && a=ok || a=bad; check "a look finds the new version (state available)" $a
grep -q "info/refs" "$tmp/requests.log" && a=ok || a=bad; check "it asked the Git address" $a
grep -q "/repos/" "$tmp/requests.log" && a=bad || a=ok; check "it made no API request at all (no commits, no compare)" $a
rm -f "$tmp/requests.log"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 --
[ "$(result)" = waiting_for_night ] && a=ok || a=bad; check "a daytime run only records the waiting version" $a
grep -q "/repos/" "$tmp/requests.log" && a=bad || a=ok; check "and made no API request" $a
rm -f "$tmp/requests.log"
run $NEW A=1 --
[ "$(result)" = up_to_date ] && a=ok || a=bad; check "an installed version is up_to_date" $a
grep -q "/repos/" "$tmp/requests.log" && a=bad || a=ok; check "and made no API request" $a
rm -f "$tmp/requests.log"
run $OLD A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "a real install still works" $a
grep -q "/repos/$REPO/compare/" "$tmp/requests.log" && a=ok || a=bad; check "the comparison (never go backwards) is asked just before the install" $a
grep -q "/repos/$REPO/commits/" "$tmp/requests.log" && a=bad || a=ok; check "the commit itself was not asked from the API" $a
rm -f "$tmp/refs-on"; touch "$tmp/refs-nobranch"
run $OLD A=1 --
[ "$(result)" = no_release ] && a=ok || a=bad; check "an answer without the branch is no_release" $a
rm -f "$tmp/refs-nobranch"; touch "$tmp/refs-garbage"
rm -f "$tmp/requests.log"
run $OLD A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "an answer that is not Git's falls back to the API and still updates" $a
grep -q "/repos/$REPO/commits/" "$tmp/requests.log" && a=ok || a=bad; check "the fallback asked the API" $a
rm -f "$tmp/refs-garbage"

[ $fail = 0 ] && echo "Auto-update OK." || { echo "Auto-update has problems."; sed -n 1,60p "$tmp/out.txt"; }
exit $fail
