#!/usr/bin/env bash
# Tests scripts/prune-image-versions.sh against a fake gh (patch 439). Run: bash scripts/test-prune-image-versions.sh
set -eu
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat > "$tmp/bin/gh" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$*" in
  "api /users/"*" --jq .type") echo "${FAKE_KIND:-User}" ;;
  "api --paginate "*) [ -z "${FAKE_LIST_FAIL:-}" ] || exit 1; cat "$FAKE_VERSIONS" ;;
  "api -X DELETE "*) [ -z "${FAKE_DELETE_FAIL:-}" ] || exit 1 ;;
esac
FAKE
chmod +x "$tmp/bin/gh"
sha() { printf '%040d' "$1"; }
old=$(date -u -d '3 days ago' +%Y-%m-%dT%H:%M:%SZ); fresh=$(date -u +%Y-%m-%dT%H:%M:%SZ)
cat > "$tmp/versions" <<JSON
{"id":1,"created_at":"2026-12-01T10:00:00Z","tags":["$(sha 1)"]}
{"id":2,"created_at":"2026-12-02T10:00:00Z","tags":["$(sha 2)"]}
{"id":3,"created_at":"2026-12-03T10:00:00Z","tags":["$(sha 3)"]}
{"id":4,"created_at":"2026-12-04T10:00:00Z","tags":["$(sha 4)"]}
{"id":5,"created_at":"2026-12-04T11:00:00Z","tags":["buildcache"]}
{"id":6,"created_at":"$old","tags":[]}
{"id":7,"created_at":"$fresh","tags":[]}
{"id":8,"created_at":"2026-11-01T10:00:00Z","tags":["manual-note"]}
JSON
fail=0
run() { # run <name> <expected ok|error> [VAR=value ...]
  name=$1; expected=$2; shift 2
  export FAKE_LOG="$tmp/$name.log"; : > "$FAKE_LOG"
  if env PATH="$tmp/bin:$PATH" GH_TOKEN=x OWNER=ItzVickyyy COMMIT="$(sha 4)" FAKE_VERSIONS="$tmp/versions" "$@" \
    bash "$root/scripts/prune-image-versions.sh" > "$tmp/$name.out" 2>&1; then got=ok; else got=error; fi
  [ "$got" = "$expected" ] || { echo "FAIL: $name: expected $expected, got $got"; cat "$tmp/$name.out"; fail=1; }
}
deleted() { grep -o 'DELETE .*/versions/[0-9]*' "$tmp/$1.log" | sed 's|.*/||' | sort -n | tr '\n' ' '; }
want() { [ "$(deleted "$1")" = "$2 " ] || { echo "FAIL: $1 deleted [$(deleted "$1")], wanted [$2]"; fail=1; }; }

echo "-- keeps the newest two, the cache, the current one and other tags; removes the rest"
run basic ok
want basic "1 2 6"
grep -q 'api /users/ItzVickyyy --jq .type' "$tmp/basic.log" && grep -q '/users/ItzVickyyy/packages/container/mayondon-backend/versions' "$tmp/basic.log" || { echo "FAIL: user path"; fail=1; }
echo "-- KEEP=3 keeps one more"
run keep3 ok KEEP=3
want keep3 "1 6"
echo "-- an organization uses the organization path"
run org ok FAKE_KIND=Organization
grep -q '/orgs/ItzVickyyy/packages/container/mayondon-backend/versions/1' "$tmp/org.log" || { echo "FAIL: org path"; fail=1; }
echo "-- a dry run deletes nothing"
run dry ok DRY_RUN=true
[ -z "$(deleted dry)" ] && grep -q "would delete version 1" "$tmp/dry.out" || { echo "FAIL: dry run"; fail=1; }
echo "-- a failed listing deletes nothing"
run listfail error FAKE_LIST_FAIL=1
[ -z "$(deleted listfail)" ] || { echo "FAIL: deleted after a failed listing"; fail=1; }
echo "-- a commit that is not in the list deletes nothing"
run nocurrent error COMMIT="$(sha 99)"
[ -z "$(deleted nocurrent)" ] || { echo "FAIL: deleted without the current version"; fail=1; }
echo "-- a bad commit or KEEP is refused"
run shortcommit error COMMIT=abc123
run keep0 error KEEP=0
run keepx error KEEP=two
echo "-- one failed delete does not stop the others"
run deletefail ok FAKE_DELETE_FAIL=1
grep -q "could not delete version 1" "$tmp/deletefail.out" || { echo "FAIL: failed delete not reported"; fail=1; }
[ "$fail" = 0 ] && echo "prune image versions: all checks passed"
exit "$fail"
