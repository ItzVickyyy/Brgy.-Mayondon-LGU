#!/usr/bin/env bash
# Runs the real Caddy with deploy/Caddyfile and checks that https:// answers a browser that opens
# the program by NUMBER address (patch 443). Browsers send no server name (SNI) for a number, and
# inside Docker the address the proxy sees is not HTTPS_HOST. Needs caddy (or CADDY=<path>),
# openssl, and free ports 80 and 443.
set -eu
root=$(git rev-parse --show-toplevel)
caddy=${CADDY:-caddy}
tmp=$(mktemp -d)
pid=
trap '[ -n "$pid" ] && kill "$pid" 2>/dev/null; rm -rf "$tmp"' EXIT
sed 's/reverse_proxy backend:8000/respond "ok"/' "$root/deploy/Caddyfile" > "$tmp/Caddyfile"
fail=0
for host in 192.0.2.5 mayondon.test; do
    HTTPS_HOST=$host XDG_DATA_HOME="$tmp/data" XDG_CONFIG_HOME="$tmp/config" \
        "$caddy" run --config "$tmp/Caddyfile" --adapter caddyfile >"$tmp/log" 2>&1 &
    pid=$!
    sleep 3
    kill -0 "$pid" 2>/dev/null || { cat "$tmp/log"; exit 1; }
    # 192.0.2.5 is never this machine's own address, as in Docker.
    if [ "$host" = 192.0.2.5 ]; then name=-noservername; else name="-servername $host"; fi
    # shellcheck disable=SC2086
    out=$(echo | timeout 5 openssl s_client -connect 127.0.0.1:443 $name 2>&1 || true)
    if echo "$out" | grep -q 'BEGIN CERTIFICATE'; then echo "ok    https answers for $host ($name)"
    else echo "FAIL  https answers for $host ($name)"; fail=1; fi
    kill "$pid"; wait "$pid" 2>/dev/null || true; pid=
done
exit $fail
