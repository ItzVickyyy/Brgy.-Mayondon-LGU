#!/usr/bin/env bash
# Tests scripts/auto-update.ps1 end to end without Windows or GitHub (needs pwsh, python3):
# a fake GitHub (local web server), a fake "docker" that keeps the state of the program
# image and the database revision in files, and a fake "robocopy". Covers: a good update,
# a new version that does not start (put back when the database is unchanged, left alone
# when the database changed), already installed, a version that failed before, and
# -CheckOnly, the night-only rule (a run in the daytime only records that a version is waiting;
# -Now installs at any hour and uses up the Update button's request file) and
# update-watcher.ps1 (one pass: request, night, check) and, since patch 416, that a look at GitHub uses the
# plain Git address and makes no API request, and since patch 429 the optional update token (private repository,
# expired token, rate limit and back-off, the token only ever sent to the API and the Git address). Run from anywhere inside the clone:  bash scripts/test-auto-update.sh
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
mkdir -p "$tmp/base/backend"
echo 'COPY ./frontend/build-info.json /app/backend/build-info.json' > "$tmp/base/backend/Dockerfile"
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
tmp, old, new, repo, token = sys.argv[1:6]
import base64
BEARER = "Bearer " + token
BASIC = "Basic " + base64.b64encode(("x-access-token:" + token).encode()).decode()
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
        a = self.headers.get("Authorization", "")
        kind = "none" if not a else a.split(" ")[0].lower()
        open(f"{tmp}/requests.log", "a").write(p + " auth=" + kind + "\n")
        mode = lambda n: os.path.exists(f"{tmp}/mode-{n}")
        signed = a in (BEARER, BASIC)
        # Patch 429 modes: badtoken = the token is expired (any sign-in is answered 401, anonymous requests work, a public
        # repository); private = nothing works without the token (401 on the Git address, 404 elsewhere); ratelimit = the API
        # answers 403 with the rate-limit headers.
        if mode("badtoken") and a:
            self.send_response(401); self.end_headers(); return
        if mode("private") and not signed and not p.startswith("/codeload/"):  # the redirect target is a signed address and needs no token
            self.send_response(401 if p.startswith(f"/{repo}/info/refs") else 404); self.end_headers(); return
        if mode("ratelimit") and p.startswith("/repos/"):
            import time
            self.send_response(403); self.send_header("X-RateLimit-Remaining", "0"); self.send_header("X-RateLimit-Reset", str(int(time.time()) + 1800)); self.end_headers(); return
        if p == f"/repos/{repo}/zipball/{new}":
            if not signed: self.send_response(404); self.end_headers(); return
            self.send_response(302); self.send_header("Location", f"http://127.0.0.1:{s.server_address[1]}/codeload/{new}.zip"); self.end_headers(); return
        if p == f"/codeload/{new}.zip": body, kind = open(f"{tmp}/release.zip", "rb").read(), "application/zip"
        elif p == "/user":
            if not signed: self.send_response(401); self.end_headers(); return
            self.send_response(200); self.send_header("X-OAuth-Scopes", open(f"{tmp}/scopes").read().strip()); self.send_header("Content-Length", "2"); self.end_headers(); self.wfile.write(b"{}"); return
        elif p == f"/repos/{repo}": body, kind = json.dumps({"full_name": repo}).encode(), "application/json"
        elif p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-on"):
            body, kind = adv(["Production", "master"]), "application/x-git-upload-pack-advertisement"
        elif p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-nobranch"):
            body, kind = adv(["master"]), "application/x-git-upload-pack-advertisement"
        elif p.startswith(f"/{repo}/info/refs") and os.path.exists(f"{tmp}/refs-garbage"):
            body, kind = b"<html>not a Git answer</html>", "text/html"
        elif p == f"/repos/{repo}/commits/Production": body, kind = json.dumps({"sha": new}).encode(), "application/json"
        elif p.startswith(f"/repos/{repo}/contents/frontend/src/config/releases.json?ref="):
            # patch 441: the release notes of the waiting commit; only the raw media type is accepted, as on GitHub
            if mode("notes-error"): self.send_response(500); self.end_headers(); return
            if self.headers.get("Accept", "") != "application/vnd.github.raw+json" or not p.endswith("ref=" + new) or not os.path.exists(f"{tmp}/releases.json"):
                self.send_response(404); self.end_headers(); return
            body, kind = open(f"{tmp}/releases.json", "rb").read(), "text/plain; charset=utf-8"
        elif p.startswith(f"/repos/{repo}/compare/"): body, kind = json.dumps({"status": "ahead"}).encode(), "application/json"
        elif p == f"/{repo}/archive/{new}.zip": body, kind = open(f"{tmp}/release.zip", "rb").read(), "application/zip"
        else: self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(f"{tmp}/port", "w").write(str(s.server_address[1]))
s.serve_forever()
PY
TOKEN="tokentest_abcdefghijklmnop1234"
python3 "$tmp/server.py" "$tmp" "$OLD" "$NEW" "$REPO" "$TOKEN" &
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
# patch 431: sign-in, download and sign-out of the published image, always with a temporary settings folder
if [ "$1" = --config ]; then
  shift 2; [ "$1" != --host ] || shift 2
  case "$1" in
    login) cat > "$S/stdin.txt"; [ -z "${FAKE_LOGINFAIL:-}" ] || exit 1 ;;
    logout) echo logout >> "$S/events.log" ;;
    pull)
      n=$(cat "$S/pulls" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$S/pulls"
      if [ -n "${FAKE_PULLHANG:-}" ]; then echo hang >> "$S/events.log"; exec sleep 60; fi
      if [ -n "${FAKE_PULLDENIED:-}" ]; then echo "Error response from daemon: denied" >&2; exit 1; fi
      if [ "$n" -le "${FAKE_NOTYET:-0}" ]; then echo "Error response from daemon: manifest unknown" >&2; exit 1; fi
      echo pull >> "$S/events.log"; echo "$2" > "$S/pulled" ;;
  esac
  exit 0
fi
case "$*" in
  "context inspect --format {{.Endpoints.docker.Host}}") echo "unix:///var/run/docker.sock"; exit 0 ;;
  "image inspect ghcr.io/"*"{{json .Config.Labels}}")
    rev=${FAKE_REVISION:-$(sed 's/.*://' "$S/pulled")}; printf '{"org.opencontainers.image.revision":"%s"}\n' "$rev"; exit 0 ;;
  "tag ghcr.io/"*" backend:latest") if [ -n "${FAKE_NEWBAD:-}" ]; then echo bad > "$S/latest"; else echo new > "$S/latest"; fi; exit 0 ;;
  "compose -f compose.yml up -d --no-build") echo up >> "$S/events.log"; exit 0 ;;
esac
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
  "compose -f compose.yml up -d") echo up >> "$S/events.log"; [ -z "${FAKE_UPFAIL:-}" ] || [ "$latest" != bad ] || exit 1 ;;
  "compose -f compose.yml build backend")
    echo build >> "$S/events.log"
    echo "Image backend:latest Building" >&2
    [ -n "${FAKE_BUILDFAIL:-}" ] && exit 1
    if [ -n "${FAKE_NEWBAD:-}" ]; then echo bad > "$S/latest"; else echo new > "$S/latest"; fi
    [ -n "${FAKE_DBCHANGE:-}" ] && echo rev2 > "$S/rev" ;;
  "compose -f compose.yml exec -T db psql"*) cat "$S/rev" ;;
  "compose -f compose.yml exec -T backend cat /app/backend/build-info.json")
    case "${FAKE_RUNNING:-}" in
      "") ;;
      missing) echo "cat: /app/backend/build-info.json: No such file or directory" >&2; exit 1 ;;
      *) printf '{"full":"%s"}\n' "$FAKE_RUNNING" ;;
    esac ;;
  "compose -f compose.yml stop backend") echo stop >> "$S/events.log" ;;
  "compose -f compose.yml run --rm --no-deps -T --entrypoint python backend -m app.rollback_cli "*)
    echo undo >> "$S/events.log"
    [ -z "${FAKE_UNDOFAIL:-}" ] || exit 1
    for last; do :; done; echo "$last" > "$S/rev" ;;
  "compose -f compose.yml up -d --no-build --force-recreate backend"|"compose -f compose.yml up -d --no-build backend") echo up >> "$S/events.log" ;;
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
  # KEEP_BACKUPS=1: the backups folder of the previous run stays (a pause written by one run is read by the next).
  rm -rf "$tmp/keepbk"; [ -z "${KEEP_BACKUPS:-}" ] || cp -a "$tmp/app/backups" "$tmp/keepbk" 2>/dev/null || true
  rm -rf "$tmp/app" "$tmp/state"; mkdir -p "$tmp/app" "$tmp/state"
  cp -a "$tmp/base/." "$tmp/app/"; echo 'x=1' > "$tmp/app/.env"
  [ ! -d "$tmp/keepbk" ] || { mkdir -p "$tmp/app/backups"; cp -a "$tmp/keepbk/." "$tmp/app/backups/"; }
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

echo "-- patch 433: a changed database is taken back, then the old program is put back"
run $OLD FAKE_NEWBAD=1 FAKE_DBCHANGE=1 --
[ "$(result)" = rolled_back ] && a=ok || a=bad; check "result is rolled_back" $a
[ "$(state latest)" = old ] && [ "$(state rev)" = rev1 ] && a=ok || a=bad; check "the old image and the old database revision are back" $a
ev=$(tr '\n' ',' < "$tmp/state/events.log")
case "$ev" in *"stop,undo,up,"*) a=ok ;; *) a=bad; echo "      events: $ev" ;; esac
check "the program was stopped before the database was taken back, then started" $a

echo "-- patch 433: the database change cannot be undone"
run $OLD FAKE_NEWBAD=1 FAKE_DBCHANGE=1 FAKE_UNDOFAIL=1 --
[ "$(result)" = failed ] && a=ok || a=bad; check "result is failed" $a
[ "$(state latest)" = bad ] && [ "$(state rev)" = rev2 ] && a=ok || a=bad; check "nothing was put back over a changed database" $a

echo "-- patch 436: success needs the running program to be the new version"
run $OLD FAKE_RUNNING=$NEW --
[ "$(result)" = updated ] && grep -q "The running program is version 2222222" "$tmp/out.txt" && a=ok || a=bad; check "the new version is confirmed" $a
for r in $OLD missing; do
  run $OLD FAKE_RUNNING=$r --
  [ "$(result)" = failed ] && [ "$(cat "$tmp/app/.installed-commit")" = "$OLD" ] && grep -q "NOT the new version" "$tmp/out.txt" && a=ok || a=bad
  check "running $r is not reported as updated" $a
done
run $OLD A=1 --
[ "$(result)" = updated ] && grep -q "Could not read the running version" "$tmp/out.txt" && a=ok || a=bad; check "no answer is a warning, not a failure" $a

echo "-- patch 437: an update run by hand is undone too"
# usage: manual [NAME=value ...]; the same fresh copy as run, then update.ps1 -From as a person would
manual() {
  run $OLD A=1 -- -CheckOnly
  rm -rf "$tmp/src"; mkdir "$tmp/src"; cp -a "$tmp/base/." "$tmp/src/"
  : > "$tmp/state/events.log"
  (cd "$tmp/app" && env FAKE_STATE="$tmp/state" "$@" timeout 120 pwsh -NoProfile -File scripts/update.ps1 -From "$tmp/src" > "$tmp/out.txt" 2>&1) && code=0 || code=$?
}
for up in A=1 FAKE_UPFAIL=1; do
  manual FAKE_NEWBAD=1 FAKE_DBCHANGE=1 $up
  [ "$code" = 1 ] && [ "$(state latest)" = old ] && [ "$(state rev)" = rev1 ] && grep -q "PREVIOUS VERSION IS BACK" "$tmp/out.txt" && a=ok || a=bad
  check "manual update: database and program are put back ($up)" $a
done
manual FAKE_NEWBAD=1
[ "$(state latest)" = old ] && ! grep -qx undo "$tmp/state/events.log" && a=ok || a=bad; check "manual update: unchanged database, only the program is put back" $a
manual FAKE_NEWBAD=1 FAKE_DBCHANGE=1 FAKE_UNDOFAIL=1
[ "$(state latest)" = bad ] && [ "$(state rev)" = rev2 ] && grep -q "could not be undone automatically" "$tmp/out.txt" && a=ok || a=bad
check "manual update: a refused undo leaves everything and prints the way back" $a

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
grep "/repos/" "$tmp/requests.log" | grep -qv "/contents/" && a=bad || a=ok; check "it made no commits or compare request (only the one release-notes request of patch 441)" $a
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

echo "-- patch 429: the optional update token (set-update-token.ps1)"
tokdir="$tmp/tok"; rm -rf "$tokdir"
tokenv=(MAYONDON_TOKEN_DIR="$tokdir" MAYONDON_TOKEN_TEST_KEY=0123456789abcdef)
settoken() { # usage: settoken <token> <expires> [extra script arguments]
  t=$1; e=$2; shift 2
  mkdir -p "$tmp/app/backups"
  (cd "$tmp/app" && env "${tokenv[@]}" timeout 60 pwsh -NoProfile -Command \
    "& ./scripts/set-update-token.ps1 -Repo '$REPO' -ApiBase '$base' -Expires '$e' -Token (ConvertTo-SecureString '$t' -AsPlainText -Force) $*" \
    > "$tmp/set.txt" 2>&1) && setcode=0 || setcode=$?
}
future=$(date -d "+90 days" +%Y-%m-%d); soon=$(date -d "+10 days" +%Y-%m-%d)
run $OLD A=1 -- -CheckOnly
settoken "$TOKEN" "$future"
[ "$setcode" = 0 ] && [ -s "$tokdir/update-token.dat" ] && a=ok || { a=bad; cat "$tmp/set.txt"; }; check "a good token is checked with GitHub and stored" $a
grep -q "$TOKEN" "$tokdir/update-token.dat" "$tmp/set.txt" "$tmp/app/backups/update-token-info.json" && a=bad || a=ok; check "the token text is in no file and not on screen" $a
grep -q "\"expires\": *\"$future\"" "$tmp/app/backups/update-token-info.json" && a=ok || a=bad; check "the expiry day is recorded" $a
grep -q "/repos/$REPO auth=bearer" "$tmp/requests.log" && a=ok || a=bad; check "the token was checked with the API, signed in" $a
(cd "$tmp/app" && env "${tokenv[@]}" pwsh -NoProfile -File scripts/set-update-token.ps1 -Show > "$tmp/set.txt" 2>&1); grep -q "expires on $future" "$tmp/set.txt" && a=ok || a=bad; check "-Show names the expiry day" $a
rm -f "$tokdir/update-token.dat"
settoken "short" "$future"
[ "$setcode" != 0 ] && [ ! -e "$tokdir/update-token.dat" ] && a=ok || a=bad; check "something that is not a token shape is refused" $a
settoken "$TOKEN" "2020-01-01"
[ "$setcode" != 0 ] && [ ! -e "$tokdir/update-token.dat" ] && a=ok || a=bad; check "an expiry day in the past is refused" $a
settoken "$TOKEN" "01/02/2030"
[ "$setcode" != 0 ] && [ ! -e "$tokdir/update-token.dat" ] && a=ok || a=bad; check "an expiry day not written yyyy-MM-dd is refused" $a
touch "$tmp/mode-badtoken"
settoken "$TOKEN" "$future"
[ "$setcode" != 0 ] && [ ! -e "$tokdir/update-token.dat" ] && grep -q "refused" "$tmp/set.txt" && a=ok || a=bad; check "a token GitHub refuses is not stored" $a
rm -f "$tmp/mode-badtoken"
settoken "$TOKEN" "$future"
(cd "$tmp/app" && env "${tokenv[@]}" pwsh -NoProfile -File scripts/set-update-token.ps1 -Remove > "$tmp/set.txt" 2>&1)
[ ! -e "$tokdir/update-token.dat" ] && [ ! -e "$tmp/app/backups/update-token-info.json" ] && a=ok || a=bad; check "-Remove deletes the token and its expiry note" $a

echo "-- patch 429: without a token nothing changes"
touch "$tmp/refs-on"; rm -f "$tmp/requests.log"
run $OLD A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
grep -q "auth=bearer\|auth=basic" "$tmp/requests.log" && a=bad || a=ok; check "no request was signed in" $a
grep -q "/$REPO/archive/$NEW.zip auth=none" "$tmp/requests.log" && a=ok || a=bad; check "the ZIP came from the public archive address" $a
[ ! -e "$tmp/app/backups/update-github-block.json" ] && a=ok || a=bad; check "no block note was written" $a

echo "-- patch 429: with a token every request signs in, but the signed address of the ZIP gets no token"
settoken "$TOKEN" "$future"; rm -f "$tmp/requests.log"
run $OLD "${tokenv[@]}" --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
grep -q "info/refs?service=git-upload-pack auth=basic" "$tmp/requests.log" && a=ok || a=bad; check "the Git address got the token (Basic)" $a
grep -q "/repos/$REPO/compare/.* auth=bearer" "$tmp/requests.log" && a=ok || a=bad; check "the comparison got the token (Bearer)" $a
grep -q "/repos/$REPO/zipball/$NEW auth=bearer" "$tmp/requests.log" && a=ok || a=bad; check "the ZIP was asked from the API with the token" $a
grep -q "/codeload/$NEW.zip auth=none" "$tmp/requests.log" && a=ok || a=bad; check "the redirect to the signed address was followed WITHOUT the token" $a
grep -q "/archive/" "$tmp/requests.log" && a=bad || a=ok; check "the public archive address was not used" $a
[ "$(cat "$tmp/app/.installed-commit")" = "$NEW" ] && [ -f "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "the new files are installed" $a
grep -q "$TOKEN" "$tmp/out.txt" && a=bad || a=ok; check "the token is not in the log" $a

echo "-- patch 429: a private repository without a token needs a person, and no version is marked failed"
touch "$tmp/mode-private"; rm -f "$tmp/requests.log"
run $OLD A=1 --
[ "$(result)" = auth_failed ] && a=ok || a=bad; check "result is auth_failed" $a
[ "$code" = 1 ] && a=ok || a=bad; check "exit code 1" $a
grep -q "set-update-token" "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "the message says what to do" $a
grep -q '"failed_sha": *""' "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "no version is remembered as failed" $a
grep -q '"kind": *"refused"' "$tmp/app/backups/update-github-block.json" && a=ok || a=bad; check "a refused note is written for Check-Mayondon" $a
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && [ ! -e "$tmp/state/events.log" ] && a=ok || a=bad; check "nothing was copied or built" $a
run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = none ] && a=ok || a=bad; check "a look writes no update-state (the notification keeps its last state)" $a
[ -f "$tmp/app/backups/update-github-block.json" ] && a=ok || a=bad; check "a look still writes the refused note" $a

echo "-- patch 429: a private repository with the token updates"
settoken "$TOKEN" "$future"; rm -f "$tmp/requests.log"
run $OLD "${tokenv[@]}" --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
[ ! -e "$tmp/app/backups/update-github-block.json" ] && a=ok || a=bad; check "no block note is left" $a
rm -f "$tmp/mode-private"

echo "-- patch 429: an expired token does not stop updates while the repository is public"
touch "$tmp/mode-badtoken"; rm -f "$tmp/requests.log"
run $OLD "${tokenv[@]}" --
[ "$(result)" = updated ] && a=ok || a=bad; check "result is updated" $a
grep -q "info/refs?service=git-upload-pack auth=basic" "$tmp/requests.log" && grep -q "info/refs?service=git-upload-pack auth=none" "$tmp/requests.log" && a=ok || a=bad; check "the refused sign-in was tried again without the token" $a
grep -q "/archive/$NEW.zip auth=none" "$tmp/requests.log" && a=ok || a=bad; check "the ZIP came from the public address" $a
grep -q '"kind": *"token_refused"' "$tmp/app/backups/update-github-block.json" && a=ok || a=bad; check "the refused token stays visible for Check-Mayondon" $a
touch "$tmp/mode-private"; rm -f "$tmp/mode-badtoken"
touch "$tmp/mode-badtoken"
run $OLD "${tokenv[@]}" --
[ "$(result)" = auth_failed ] && a=ok || a=bad; check "an expired token on a private repository is auth_failed" $a
grep -q "refused the update token" "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "the message names the token" $a
rm -f "$tmp/mode-private" "$tmp/mode-badtoken"

echo "-- patch 429: a rate limit (403) pauses the looks, marks nothing failed, and an administrator's Update still tries"
touch "$tmp/mode-ratelimit"; rm -f "$tmp/requests.log"
run $OLD A=1 --
[ "$(result)" = auth_failed ] && [ "$code" = 0 ] && a=ok || a=bad; check "result is auth_failed with exit code 0 (nothing to fix by hand)" $a
grep -q '"kind": *"backoff"' "$tmp/app/backups/update-github-block.json" && a=ok || a=bad; check "a back-off note is written" $a
grep -q '"failed_sha": *""' "$tmp/app/backups/last-autoupdate.json" && a=ok || a=bad; check "no version is remembered as failed" $a
[ ! -e "$tmp/app/NEW-VERSION.txt" ] && a=ok || a=bad; check "nothing was installed" $a
rm -f "$tmp/mode-ratelimit" "$tmp/requests.log"
KEEP_BACKUPS=1 run $OLD A=1 --
grep -q "is not asked until" "$tmp/out.txt" && a=ok || a=bad; check "the next run is paused and says until when" $a
[ ! -s "$tmp/requests.log" ] && a=ok || a=bad; check "the paused run made no request at all" $a
[ "$(result)" = skipped ] && a=ok || a=bad; check "the paused run is a skip" $a
KEEP_BACKUPS=1 run $OLD A=1 -- -Now
[ "$(result)" = updated ] && a=ok || a=bad; check "-Now ignores the pause and installs" $a
[ ! -e "$tmp/app/backups/update-github-block.json" ] && a=ok || a=bad; check "an answer from GitHub removes the back-off note" $a
KEEP_BACKUPS=1 run $OLD A=1 --
[ "$(result)" = updated ] && a=ok || a=bad; check "afterwards the normal run installs again" $a
rm -f "$tokdir/update-token.dat"

echo "-- patch 431: with a package token the published image is downloaded instead of built"
pkg() { # usage: pkg <token> <expires> [script arguments]
  t=$1; e=$2; shift 2
  mkdir -p "$tmp/app/backups"
  (cd "$tmp/app" && env "${tokenv[@]}" FAKE_STATE="$tmp/state" timeout 60 pwsh -NoProfile -Command \
    "& ./scripts/set-update-token.ps1 -Package -ApiBase '$base' -Expires '$e' -Token (ConvertTo-SecureString '$t' -AsPlainText -Force) $*" \
    > "$tmp/set.txt" 2>&1) && setcode=0 || setcode=$?
}
rm -rf "$tokdir"
echo "repo, read:packages" > "$tmp/scopes"; pkg "$TOKEN" "$future"
[ "$setcode" != 0 ] && [ ! -e "$tokdir/package-token.dat" ] && a=ok || { a=bad; cat "$tmp/set.txt"; }; check "a token that may do more than read:packages is refused" $a
echo "read:packages" > "$tmp/scopes"; pkg "$TOKEN" "$future"
[ "$setcode" = 0 ] && [ -s "$tokdir/package-token.dat" ] && [ ! -e "$tokdir/update-token.dat" ] && a=ok || { a=bad; cat "$tmp/set.txt"; }; check "a read:packages token is stored apart from the source token" $a
grep -q "$TOKEN" "$tokdir/package-token.dat" "$tmp/set.txt" "$tmp/app/backups/package-token-info.json" && a=bad || a=ok; check "its text is in no file and not on screen" $a
imagenote() { python3 -c "import json; print(json.load(open('$tmp/app/backups/last-image.json', encoding='utf-8-sig'))['$1'])" 2>/dev/null || echo none; }
built() { grep -q "compose -f compose.yml build" "$tmp/state/calls.log"; }
run $OLD "${tokenv[@]}" --
[ "$(result)" = updated ] && a=ok || { a=bad; cat "$tmp/out.txt"; }; check "result is updated" $a
built && a=bad || a=ok; check "nothing was built" $a
grep -q "pull ghcr.io/itzvickyyy/mayondon-backend:$NEW" "$tmp/state/calls.log" && a=ok || a=bad; check "the image of exactly that commit was pulled" $a
[ "$(state latest)" = new ] && grep -q "up -d --no-build" "$tmp/state/calls.log" && a=ok || a=bad; check "it became backend:latest and was started without building" $a
[ "$(tr -d '\r\n' < "$tmp/state/stdin.txt")" = "$TOKEN" ] && a=ok || a=bad; check "the token reached docker login on standard input" $a
grep -q "$TOKEN" "$tmp/out.txt" "$tmp/state/calls.log" "$tmp/app/backups/last-image.json" && a=bad || a=ok; check "the token is in no command line, log or note" $a
cfg=$(sed -n 's/^docker --config \([^ ]*\) .*login.*/\1/p' "$tmp/state/calls.log" | head -1)
[ -n "$cfg" ] && [ ! -e "$cfg" ] && grep -qx logout "$tmp/state/events.log" && a=ok || a=bad; check "signed out and the temporary Docker folder deleted" $a
[ "$(imagenote result)" = pulled ] && grep -Eq "^\[timing\] pull: " "$tmp/out.txt" && a=ok || a=bad; check "the download is noted and timed" $a
run $OLD "${tokenv[@]}" FAKE_NOTYET=2 --
[ "$(result)" = updated ] && [ "$(state pulls)" = 3 ] && ! built && a=ok || a=bad; check "an image GitHub is still building is waited for" $a
run $OLD "${tokenv[@]}" FAKE_NOTYET=100000 --
[ "$(result)" = updated ] && built && [ "$(state pulls)" -gt 1 ] && a=ok || a=bad; check "after the wait it builds here" $a
run $OLD "${tokenv[@]}" FAKE_NOTYET=100000 -- -Ref master
[ "$(result)" = updated ] && built && [ "$(state pulls)" = 1 ] && a=ok || { a=bad; sed -n 1,30p "$tmp/out.txt"; }; check "a test channel (-Ref master) never waits for an image" $a
run $OLD "${tokenv[@]}" FAKE_PULLDENIED=1 --
[ "$(result)" = updated ] && built && [ "$(state pulls)" = 1 ] && a=ok || a=bad; check "a refused download builds here at once" $a
case "$(imagenote reason)" in *denied*) a=ok ;; *) a=bad ;; esac; check "the reason is noted for Check-Mayondon" $a
run $OLD "${tokenv[@]}" FAKE_PULLHANG=1 --
[ "$(result)" = updated ] && built && [ "$(state pulls)" = 1 ] && a=ok || a=bad; check "a download that never ends is stopped and the update builds here" $a
case "$(imagenote reason)" in *"did not finish"*) a=ok ;; *) a=bad ;; esac; check "the stalled download is noted for Check-Mayondon" $a
run $OLD "${tokenv[@]}" FAKE_LOGINFAIL=1 --
[ "$(result)" = updated ] && built && [ "$(state pulls)" = none ] && a=ok || a=bad; check "a failed sign-in builds here without pulling" $a
run $OLD "${tokenv[@]}" FAKE_REVISION=$OLD --
[ "$(result)" = updated ] && built && ! grep -q "tag ghcr.io" "$tmp/state/calls.log" && a=ok || a=bad; check "an image labelled with another commit is never used" $a
run $OLD "${tokenv[@]}" FAKE_BACKUP_SLEEP=1 FAKE_BACKUP_FAIL=1 --
[ "$(result)" = failed ] && [ "$(state latest)" = old ] && ! grep -qx up "$tmp/state/events.log" && a=ok || a=bad; check "a failed backup also takes the downloaded image back, with no restart" $a
run $OLD "${tokenv[@]}" FAKE_NEWBAD=1 --
[ "$(result)" = rolled_back ] && [ "$(state latest)" = old ] && a=ok || a=bad; check "a downloaded version that does not start is rolled back" $a
rm -f "$tokdir/package-token.dat"
run $OLD "${tokenv[@]}" --
[ "$(result)" = updated ] && built && [ "$(state pulls)" = none ] && a=ok || a=bad; check "without a package token it builds as before" $a

echo "-- patch 441: the release notes of the waiting version are recorded once"
rm -f "$tmp"/mode-* "$tmp/requests.log"; touch "$tmp/refs-on"
python3 - "$tmp" <<'PY'
import json, sys
changes = [{"kind": "new", "area": "screens", "text": "L" * 300, "audience": "admin"},
           {"kind": "new", "area": "screens", "text": "Second note.", "audience": "weird"},
           {"kind": "new", "area": "screens", "text": "   ", "audience": "all"}]
changes += [{"kind": "fixed", "area": "screens", "text": "Note %d." % n, "audience": "all"} for n in range(3, 18)]
data = {"unreleased": [{"kind": "new", "area": "screens", "text": "Not yet released.", "audience": "all"}],
        "releases": [{"version": "1.7.0", "date": "2026-12-20", "headline": "h", "changes": changes},
                     {"version": "1.6.0", "date": "2026-12-05", "headline": "old", "changes": [{"kind": "new", "area": "screens", "text": "Old note.", "audience": "all"}]}]}
open(sys.argv[1] + "/releases.json", "w", encoding="utf-8-sig").write(json.dumps(data))
PY
notes() { python3 - "$tmp/app/backups/update-state.json" <<'PY'
import json, sys
try: n = json.load(open(sys.argv[1], encoding="utf-8-sig")).get("notes")
except Exception: n = None
if not n: print("none")
else: print("%s|%d|%d|%s|%s|%s" % (n["version"], len(n["items"]), len(n["items"][0]["text"]), n["items"][0]["audience"], n["items"][1]["audience"], n["items"][2]["text"]))
PY
}
contents() { n=$(grep -c "/contents/" "$tmp/requests.log" 2>/dev/null) || true; echo "${n:-0}"; }
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && [ "$code" = 0 ] && a=ok || a=bad; check "a look still finds the version" $a
[ "$(notes)" = "1.7.0|12|200|admin|all|Note 3." ] && a=ok || { a=bad; echo "got: $(notes)"; }; check "the newest release's notes are recorded: capped at 12 items of 200 characters, empty ones skipped, an unknown audience becomes all" $a
[ "$(contents)" = 1 ] && grep -q "contents/frontend/src/config/releases.json?ref=$NEW auth=none" "$tmp/requests.log" && a=ok || a=bad; check "it fetched releases.json of exactly that commit, once, with the raw media type" $a
grep -q "Not yet released" "$tmp/app/backups/update-state.json" && a=bad || a=ok; check "the unreleased list is not recorded" $a
rm -f "$tmp/releases.json" "$tmp/requests.log"
CLOCK=2026-11-22T14:00:00 KEEP_BACKUPS=1 run $OLD A=1 -- -CheckOnly -Record
[ "$(notes)" = "1.7.0|12|200|admin|all|Note 3." ] && a=ok || a=bad; check "a later look for the same commit keeps the notes" $a
[ "$(contents)" = 0 ] && a=ok || a=bad; check "and does not fetch again" $a
CLOCK=2026-11-22T14:00:00 KEEP_BACKUPS=1 run $OLD A=1 --
[ "$(result)" = waiting_for_night ] && [ "$(notes)" = "1.7.0|12|200|admin|all|Note 3." ] && [ "$(contents)" = 0 ] && a=ok || a=bad; check "a daytime run keeps them without any request" $a
# a different waiting commit in the old state means a new fetch
python3 - "$tmp/app/backups/update-state.json" <<'PY'
import json, sys
p = sys.argv[1]; d = json.load(open(p, encoding="utf-8-sig")); d["target"] = "9999999"; d["notes"]["version"] = "1.6.5"
open(p, "w", encoding="utf-8").write(json.dumps(d))
PY
cp "$tmp/app/backups/update-state.json" "$tmp/keep-state.json"
echo '{"releases":[{"version":"1.8.0","changes":[{"text":"Fresh note.","audience":"all"},{"text":"Two.","audience":"all"},{"text":"Three.","audience":"all"}]}]}' > "$tmp/releases.json"
rm -f "$tmp/requests.log"
CLOCK=2026-11-22T14:00:00 KEEP_BACKUPS=1 run $OLD A=1 -- -CheckOnly -Record
[ "$(notes)" = "1.8.0|3|11|all|all|Three." ] && [ "$(contents)" = 1 ] && a=ok || { a=bad; echo "got: $(notes)"; }; check "a new waiting commit gets a new fetch and new notes" $a
rm -f "$tmp/releases.json"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && [ "$code" = 0 ] && [ "$(notes)" = none ] && a=ok || a=bad; check "a commit whose file GitHub does not have: the look works, no notes" $a
echo '<html>not json' > "$tmp/releases.json"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && [ "$code" = 0 ] && [ "$(notes)" = none ] && a=ok || a=bad; check "an answer that is not JSON: the look works, no notes" $a
echo '{"releases":[{"version":"1.7.0-<b>x</b>","changes":[{"text":"x","audience":"all"}]}]}' > "$tmp/releases.json"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(notes)" = none ] && a=ok || a=bad; check "a version that is not a plain number gives no notes" $a
echo '{"releases":[],"unreleased":[{"text":"x"}]}' > "$tmp/releases.json"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(notes)" = none ] && a=ok || a=bad; check "a file with no release entry gives no notes" $a
cp "$tmp/keep-state.json" "$tmp/notes-ok.json"
echo '{"releases":[{"version":"1.9.0","changes":[{"text":"x","audience":"all"},{"text":"y","audience":"all"},{"text":"z","audience":"all"}]}]}' > "$tmp/releases.json"
touch "$tmp/mode-notes-error"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && [ "$code" = 0 ] && [ "$(notes)" = none ] && a=ok || a=bad; check "a server error on the file: the look works, no notes" $a
rm -f "$tmp/mode-notes-error"; touch "$tmp/mode-ratelimit"
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && [ "$code" = 0 ] && [ "$(notes)" = none ] && [ ! -e "$tmp/app/backups/update-github-block.json" ] && a=ok || a=bad; check "a rate limit on the file never pauses the looks or fails the look" $a
rm -f "$tmp/mode-ratelimit"
# the notes go with the waiting state only
CLOCK=2026-11-22T14:00:00 run $OLD A=1 -- -CheckOnly -Record
[ "$(statefield state)" = available ] && a=ok || a=bad; check "(setup) a look with valid notes" $a
run $OLD A=1 --
[ "$(result)" = updated ] && [ "$(statefield state)" = up_to_date ] && [ "$(notes)" = none ] && a=ok || a=bad; check "after the install the state carries no notes" $a
rm -f "$tmp/releases.json"

[ $fail = 0 ] && echo "Auto-update OK." || { echo "Auto-update has problems."; sed -n 1,60p "$tmp/out.txt"; }
exit $fail
