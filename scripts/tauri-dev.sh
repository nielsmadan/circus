#!/usr/bin/env bash
set -euo pipefail

port="${WEB_DEV_PORT:-}"

if [ -z "$port" ]; then
    exec pnpm tauri dev "$@"
fi

if ! [[ "$port" =~ ^[0-9]+$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "WEB_DEV_PORT must be an integer between 1 and 65535 (got: $port)" >&2
    exit 1
fi

config_json=$(cat <<EOF
{"build":{"devUrl":"http://127.0.0.1:${port}"},"app":{"security":{"devCsp":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src ipc: http://ipc.localhost http://127.0.0.1:${port} ws://127.0.0.1:${port}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}}}
EOF
)

exec pnpm tauri dev --config "$config_json" "$@"
