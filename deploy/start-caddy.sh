#!/bin/sh
# Starts the HTTPS proxy (patch 445). HTTPS_HOST may hold several addresses separated by commas,
# but Caddy wants "a, b" for the addresses and ONE name for default_sni, so both are made here.
# A browser that opens a number address sends no name: the number address is therefore the
# default. Only one number address can work.
sites= first= number=
for host in $(printf '%s' "${HTTPS_HOST:-}" | tr ',\r' '  '); do
    sites="${sites:+$sites, }$host"
    first="${first:-$host}"
    case $host in
        *[!0-9.]*) ;;
        *) number="${number:-$host}" ;;
    esac
done
export HTTPS_SITES="${sites:-localhost}"
export HTTPS_DEFAULT_SNI="${number:-${first:-localhost}}"
exec "${CADDY:-caddy}" run --config "${CADDYFILE:-/etc/caddy/Caddyfile}" --adapter caddyfile
