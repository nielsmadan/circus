#!/usr/bin/env bash
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
T="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$T"' EXIT

mkdir -p "$T/bin"
cat > "$T/bin/pnpm" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@"
SH
chmod +x "$T/bin/pnpm"

run_dev() {
  PATH="$T/bin:$PATH" bash "$REPO/scripts/tauri-dev.sh" "$@"
}

out="$(WEB_DEV_PORT="" run_dev --extra)"
expected=$'tauri\ndev\n--extra'
if [ "$out" != "$expected" ]; then
  echo "default mode mismatch: got [$out]" >&2
  exit 1
fi

out="$(WEB_DEV_PORT=1425 run_dev --extra)"
line1="$(printf '%s\n' "$out" | sed -n '1p')"
line2="$(printf '%s\n' "$out" | sed -n '2p')"
line3="$(printf '%s\n' "$out" | sed -n '3p')"
line4="$(printf '%s\n' "$out" | sed -n '4p')"
line5="$(printf '%s\n' "$out" | sed -n '5p')"

if [ "$line1" != "tauri" ] || [ "$line2" != "dev" ] || [ "$line3" != "--config" ] || [ "$line5" != "--extra" ]; then
  echo "allocated mode args mismatch: got [$out]" >&2
  exit 1
fi

dev_url="$(printf '%s' "$line4" | jq -r '.build.devUrl')"
dev_csp="$(printf '%s' "$line4" | jq -r '.app.security.devCsp')"
prod_csp_override="$(printf '%s' "$line4" | jq -r '.app.security.csp // "absent"')"

if [ "$dev_url" != "http://127.0.0.1:1425" ]; then
  echo "unexpected devUrl: $dev_url" >&2
  exit 1
fi
if [ "$prod_csp_override" != "absent" ]; then
  echo "production csp should not be overridden: $prod_csp_override" >&2
  exit 1
fi
case "$dev_csp" in
  *"connect-src ipc: http://ipc.localhost http://127.0.0.1:1425 ws://127.0.0.1:1425;"*) ;;
  *)
    echo "unexpected devCsp: $dev_csp" >&2
    exit 1
    ;;
esac

for bad in abc 0 65536 -1; do
  if WEB_DEV_PORT="$bad" run_dev >/dev/null 2>&1; then
    echo "expected failure for WEB_DEV_PORT=$bad" >&2
    exit 1
  fi
done

echo "tauri-dev-test.sh: ok"
