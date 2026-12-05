#!/usr/bin/env bash
# Builds the office program image for one commit and, for a release, publishes it
# (Update speed plan S4). Run by .github/workflows/release-image.yml. Nothing on an
# office computer downloads the image yet: update.ps1 still builds it there.
#
#   COMMIT   full commit hash to build; must be the checked-out commit
#   OWNER    GitHub account or organization that owns the package
#   REPO     owner/name of this repository (links the package to it)
#   PUBLISH  "true" pushes the image; anything else only builds and measures it
#   REF      Git ref of the run; publishing is refused unless it is Production
set -euo pipefail

: "${COMMIT:?COMMIT is not set}" "${OWNER:?OWNER is not set}" "${REPO:?REPO is not set}"
PUBLISH=${PUBLISH:-false}
REF=${REF:-}

fail() { echo "ERROR: $*" >&2; exit 1; }

printf '%s' "$COMMIT" | grep -Eq '^[0-9a-f]{40}$' || fail "COMMIT is not a full commit hash: $COMMIT"
root=$(git rev-parse --show-toplevel)
cd "$root"
[ "$(git rev-parse HEAD)" = "$COMMIT" ] || fail "The checked-out commit is not $COMMIT."
if [ "$PUBLISH" = true ] && [ "$REF" != refs/heads/Production ]; then
  fail "Only the Production branch may publish (this run: ${REF:-unknown})."
fi

# Image names must be lowercase. The name is fixed: the repository's own name is not a
# valid image name.
image="ghcr.io/$(printf '%s' "$OWNER" | tr '[:upper:]' '[:lower:]')/mayondon-backend"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src"
# Build from the release archive, the same files an office computer builds from. Making
# the archive is also what writes the commit into frontend/build-info.json (export-subst).
git archive HEAD | tar -x -C "$tmp/src"
grep -Fq "\"full\": \"$COMMIT\"" "$tmp/src/frontend/build-info.json" \
  || fail "frontend/build-info.json in the archive does not name $COMMIT."

# The inline cache and the "buildcache" tag let the next release reuse unchanged layers,
# so that a computer which has the last image only downloads what changed. A missing
# cache (the first run) is only a warning from Docker.
started=$(date +%s)
docker buildx build --load --platform linux/amd64 --provenance=false \
  --file "$tmp/src/backend/Dockerfile" \
  --build-arg BUILDKIT_INLINE_CACHE=1 \
  --cache-from "type=registry,ref=$image:buildcache" \
  --label "org.opencontainers.image.revision=$COMMIT" \
  --label "org.opencontainers.image.source=https://github.com/$REPO" \
  --tag "$image:$COMMIT" \
  "$tmp/src"
build_seconds=$(($(date +%s) - started))

revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image:$COMMIT")
[ "$revision" = "$COMMIT" ] || fail "The built image is labelled '$revision', not $COMMIT."

# About what a first download costs, and what one stored version takes at most.
bytes=$(docker save "$image:$COMMIT" | gzip -c | wc -c)
megabytes=$(((bytes + 524288) / 1048576))

if [ "$PUBLISH" = true ]; then
  docker push "$image:$COMMIT"
  docker tag "$image:$COMMIT" "$image:buildcache"
  docker push "$image:buildcache"
  result="published"
else
  result="built only, NOT published"
fi

report="Image $image:$COMMIT: $result. Compressed size about $megabytes MB. Build $build_seconds s."
echo "$report"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "$report" >> "$GITHUB_STEP_SUMMARY"
fi
