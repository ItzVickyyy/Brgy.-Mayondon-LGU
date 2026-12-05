#!/usr/bin/env bash
# Runs the real Caddy with deploy/Caddyfile and checks that https:// answers a browser that opens
# the program by NUMBER address (patch 443). Browsers send no server name (SNI) for a number, and
# inside Docker the address the proxy sees is not HTTPS_HOST. Needs caddy (or CADDY=<path>),
# openssl, and free ports 80 and 443. Starts Caddy through deploy/start-caddy.sh as Compose does,
# also with several addresses in HTTPS_HOST (patch 445).
set -eu
root=$(git rev-parse --show-toplevel)
caddy=${CADDY:-caddy}
tmp=$(mktemp -d)
pid=
trap '[ -n "$pid" ] && kill "$pid" 2>/dev/null; rm -rf "$tmp"' EXIT
sed 's/reverse_proxy backend:8000/respond "ok"/' "$root/deploy/Caddyfile" > "$tmp/Caddyfile"
fail=0
# check <HTTPS_HOST> <address>...: every address must get a certificate made for it.
check() {
    value=$1; shift
    HTTPS_HOST=$value CADDY=$caddy CADDYFILE="$tmp/Caddyfile" \
        XDG_DATA_HOME="$tmp/data" XDG_CONFIG_HOME="$tmp/config" \
        sh "$root/deploy/start-caddy.sh" >"$tmp/log" 2>&1 &
    pid=$!
    sleep 3
    if ! kill -0 "$pid" 2>/dev/null; then
        tail -1 "$tmp/log"; echo "FAIL  Caddy starts with '$value'"; fail=1; pid=; return
    fi
    for host in "$@"; do
        # 192.0.2.5 is never this machine's own address, as in Docker.
        case $host in
            *[!0-9.]*) name="-servername $host"; want="DNS:$host" ;;
            *) name=-noservername; want="IP Address:$host" ;;
        esac
        # shellcheck disable=SC2086
        got=$(echo | timeout 5 openssl s_client -connect 127.0.0.1:443 $name 2>/dev/null |
            openssl x509 -noout -ext subjectAltName 2>/dev/null || true)
        if echo "$got" | grep -qF "$want"; then echo "ok    '$value' answers for $host"
        else echo "FAIL  '$value' answers for $host"; fail=1; fi
    done
    kill "$pid"; wait "$pid" 2>/dev/null || true; pid=
}
check 192.0.2.5 192.0.2.5
check mayondon.test mayondon.test
check 192.0.2.5,mayondon.test 192.0.2.5 mayondon.test
check mayondon.test,192.0.2.5 mayondon.test 192.0.2.5
check "mayondon.test, office.test" mayondon.test office.test
check mayondon.test,mayondon.test mayondon.test
exit $fail
