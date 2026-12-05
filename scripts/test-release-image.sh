#!/usr/bin/env bash
# Tests scripts/build-release-image.sh against a fake docker (Update speed plan S4).
# Reads HEAD. Run from anywhere inside the clone:
#   bash scripts/test-release-image.sh
set -eu
root=$(git rev-parse --show-toplevel)
cd "$root"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1 $2" in
  "buildx build")
    [ -z "${FAKE_BUILD_FAIL:-}" ] || exit 1
    for last in "$@"; do :; done
    cp "$last/frontend/build-info.json" "$FAKE_LOG.info"
    [ -e "$last/backend/Dockerfile" ] && [ ! -e "$last/docs" ] || { echo "context is not the release archive" >&2; exit 1; }
    ;;
  "image inspect") echo "${FAKE_REVISION:-$COMMIT}" ;;
  "save "*) head -c 3000000 /dev/urandom ;;
esac
FAKE
chmod +x "$tmp/bin/docker"
head_commit=$(git rev-parse HEAD)
fail=0

# run <name> <expected: ok|error> [VAR=value ...]
run() {
  name=$1; expected=$2; shift 2
  export FAKE_LOG="$tmp/$name.log"
  : > "$FAKE_LOG"
  if env PATH="$tmp/bin:$PATH" COMMIT="$head_commit" OWNER=ItzVickyyy REPO=ItzVickyyy/Example \
    PUBLISH=true REF=refs/heads/Production GITHUB_STEP_SUMMARY="$tmp/$name.summary" "$@" \
    bash "$root/scripts/build-release-image.sh" > "$tmp/$name.out" 2>&1; then got=ok; else got=error; fi
  if [ "$got" != "$expected" ]; then
    echo "FAIL: $name: expected $expected, got $got"; cat "$tmp/$name.out"; fail=1
  fi
}
has() { grep -Fq -- "$2" "$tmp/$1" || { echo "FAIL: $1 lacks: $2"; fail=1; }; }
no_push() { if grep -q '^push ' "$tmp/$1.log"; then echo "FAIL: $1 pushed an image"; fail=1; fi; }
image="ghcr.io/itzvickyyy/mayondon-backend"

echo "-- a release publishes the commit tag, then the cache tag"
run release ok
[ "$(grep '^push ' "$tmp/release.log")" = "push $image:$head_commit
push $image:buildcache" ] || { echo "FAIL: wrong pushes"; cat "$tmp/release.log"; fail=1; }
has release.log "--label org.opencontainers.image.revision=$head_commit"
has release.log "--label org.opencontainers.image.source=https://github.com/ItzVickyyy/Example"
has release.log "--cache-from type=registry,ref=$image:buildcache"
has release.log.info "\"full\": \"$head_commit\""
has release.summary "published. Compressed size about 3 MB."

echo "-- a trial run builds and measures only"
run trial ok PUBLISH=false REF=refs/heads/master
no_push trial
has trial.summary "NOT published"

echo "-- publishing from another branch is refused before anything is built"
run otherbranch error REF=refs/heads/master
[ ! -s "$tmp/otherbranch.log" ] || { echo "FAIL: docker was called"; fail=1; }

echo "-- a commit that is not checked out, or not a full hash, is refused"
run wrongcommit error COMMIT=0000000000000000000000000000000000000000
run shorthash error COMMIT=abc1234
no_push wrongcommit; no_push shorthash

echo "-- a failed build publishes nothing"
run buildfails error FAKE_BUILD_FAIL=1
no_push buildfails

echo "-- an image labelled with another commit is not published"
run wronglabel error FAKE_REVISION=1111111111111111111111111111111111111111
no_push wronglabel

[ "$fail" = 0 ] && echo "release image script: all checks passed"
exit "$fail"
