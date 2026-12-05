#!/usr/bin/env bash
# Deletes old published program images from GitHub Packages (patch 439, improvements item 9).
# Run by .github/workflows/release-image.yml after a release was published. Keeps:
#   - the version of COMMIT (the one just published; it must be in the list, else nothing is deleted),
#   - the newest KEEP versions tagged with a full commit hash (default 2),
#   - the version tagged "buildcache" (the next build reads it),
#   - any version with a tag of another kind.
# Deletes the other commit-tagged versions, and untagged versions older than one day (what is left
# when the moving buildcache tag moves on). A failed listing deletes nothing.
# Needs: gh, python3. Env: GH_TOKEN, OWNER, COMMIT; optional KEEP, PACKAGE, DRY_RUN=true.
set -euo pipefail
: "${OWNER:?OWNER is not set}" "${COMMIT:?COMMIT is not set}"
KEEP=${KEEP:-2}
PACKAGE=${PACKAGE:-mayondon-backend}
DRY_RUN=${DRY_RUN:-false}
fail() { echo "prune-image-versions: $*" >&2; exit 1; }
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "COMMIT must be a full 40-character hash"
[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 1 ] || fail "KEEP must be a whole number, 1 or more"
[[ "$PACKAGE" =~ ^[a-z0-9._-]+$ ]] || fail "PACKAGE is not a valid package name"

kind=$(gh api "/users/$OWNER" --jq .type) || fail "could not read the account type of $OWNER"
case "$kind" in
  Organization) base="/orgs/$OWNER" ;;
  User) base="/users/$OWNER" ;;
  *) fail "unknown account type: $kind" ;;
esac
versions="$base/packages/container/$PACKAGE/versions"

listing=$(gh api --paginate "$versions?per_page=100" \
  --jq '.[] | {id: .id, created_at: .created_at, tags: (.metadata.container.tags // [])}') \
  || fail "could not list the versions; nothing was deleted"

doomed=$(printf '%s\n' "$listing" | COMMIT="$COMMIT" KEEP="$KEEP" python3 -c '
import datetime, json, os, re, sys
commit, keep = os.environ["COMMIT"], int(os.environ["KEEP"])
rows = [json.loads(line) for line in sys.stdin if line.strip()]
sha = re.compile(r"^[0-9a-f]{40}$")
def when(row): return datetime.datetime.strptime(row["created_at"], "%Y-%m-%dT%H:%M:%SZ")
if not any(commit in r["tags"] for r in rows):
    sys.stderr.write("the version of this commit is not in the list; nothing was deleted\n"); sys.exit(3)
by_commit = sorted((r for r in rows if "buildcache" not in r["tags"] and any(sha.match(t) for t in r["tags"])),
                   key=when, reverse=True)
keepers = {r["id"] for r in by_commit[:keep]} | {r["id"] for r in rows if commit in r["tags"]}
cutoff = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) - datetime.timedelta(days=1)
for r in rows:
    if r["id"] in keepers or "buildcache" in r["tags"]: continue
    if not r["tags"] and when(r) < cutoff: print(r["id"])
    elif r["tags"] and all(sha.match(t) for t in r["tags"]): print(r["id"])
') || fail "nothing was deleted"

count=0
for id in $doomed; do
  [[ "$id" =~ ^[0-9]+$ ]] || fail "unexpected version id: $id"
  if [ "$DRY_RUN" = true ]; then echo "would delete version $id"
  elif gh api -X DELETE "$versions/$id" > /dev/null; then echo "deleted version $id"
  else echo "could not delete version $id (left as it is)" >&2; continue; fi
  count=$((count + 1))
done
echo "prune-image-versions: $count old version(s) handled, keeping the newest $KEEP, the cache and $COMMIT"
