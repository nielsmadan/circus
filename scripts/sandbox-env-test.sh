#!/usr/bin/env bash
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
T="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$T"' EXIT

mkdir -p "$T/bin" "$T/work" "$T/empty"
for d in rl norl "it's"; do mkdir -p "$T/$d/venv/bin"; done
printf '#!/bin/sh\nexit 0\n' > "$T/rl/venv/bin/rl"
printf '#!/bin/sh\nexit 0\n' > "$T/norl/venv/bin/rl"
printf '#!/bin/sh\nexit 0\n' > "$T/it's/venv/bin/rl"
chmod +x "$T/rl/venv/bin/rl" "$T/it's/venv/bin/rl"

cat > "$T/bin/fake-python" <<'PY'
#!/usr/bin/env bash
set -euo pipefail
vars="XDG_DATA_HOME XDG_STATE_HOME SESSION_TRACKER_PROJECTS_DIR CODEX_SESSIONS_DIR PI_SESSIONS_DIR FACTORY_HOME_OVERRIDE RINGLEADER_CLAUDE_SETTINGS RINGLEADER_ANTIGRAVITY_SETTINGS CLAUDE_CONFIG_DIR CODEX_HOME"
if [ -n "${FAKE_GEN_SEEN:-}" ]; then
  for var in CLAUDE_CODE_OAUTH_TOKEN OPENROUTER_API_KEY OPENROUTER_MANAGEMENT_KEY FACTORY_API_KEY OPENCODE_API_KEY AI_GATEWAY_API_KEY RINGLEADER_USAGE_SECRET_FILE; do
    printf '%s=%s\n' "$var" "${!var-unset}"
  done > "$FAKE_GEN_SEEN"
fi
case "$FAKE_GEN_MODE" in
  fail)
    echo "export XDG_DATA_HOME=/tmp/live"
    exit 3
    ;;
  outside)
    for var in $vars; do echo "export $var=/elsewhere/$var"; done
    echo "export PATH='/elsewhere/bin':\"\$PATH\""
    ;;
  good|badpath|nomarker|secretout|secretunset)
    root=""
    while [ "$#" -gt 0 ]; do
      if [ "$1" = "--root" ]; then root="$2"; shift; fi
      shift
    done
    mkdir -p "$root"
    if [ "$FAKE_GEN_MODE" = nomarker ]; then rm -f "$root/.gui-world"; else : > "$root/.gui-world"; fi
    for var in $vars; do echo "export $var='$root/$var'"; done
    [ -z "${FAKE_GEN_OUTSIDE:-}" ] || echo "export $FAKE_GEN_OUTSIDE=/elsewhere/$FAKE_GEN_OUTSIDE"
    if [ "$FAKE_GEN_MODE" = secretout ]; then
      echo "export RINGLEADER_USAGE_SECRET_FILE=/elsewhere/usage-secrets.json"
    elif [ "$FAKE_GEN_MODE" != secretunset ]; then
      echo "export RINGLEADER_USAGE_SECRET_FILE='$root/usage-secrets.json'"
    fi
    if [ "$FAKE_GEN_MODE" = badpath ]; then
      echo "export PATH=\"\$PATH\""
    else
      echo "export PATH='$root/bin':\"\$PATH\""
    fi
    ;;
esac
PY
chmod +x "$T/bin/fake-python"
for d in rl norl "it's"; do cp "$T/bin/fake-python" "$T/$d/venv/bin/python"; done

run_case() {
  local mode="$1" project="$2"
  (cd "$T/work" && CIRCUS_RINGLEADER_DIR="$project" FAKE_GEN_MODE="$mode" FAKE_GEN_OUTSIDE="${FAKE_GEN_OUTSIDE:-}" \
    bash -c 'set -euo pipefail; source "$1/scripts/sandbox-env.sh"; printf "%s\n" "$CIRCUS_ENV_LABEL" "$CIRCUS_WORLD_ROOT" "$RINGLEADER_USAGE_SECRET_FILE"' _ "$REPO")
}

expect_failure() {
  local name="$1" mode="$2" project="$3" out status=0
  out="$(run_case "$mode" "$project" 2>/dev/null)" || status=$?
  if [ "$status" -eq 0 ]; then
    echo "FAIL $name: exited 0" >&2
    exit 1
  fi
  if printf '%s\n' "$out" | grep -qx sandbox; then
    echo "FAIL $name: printed the sandbox label" >&2
    exit 1
  fi
  echo "ok   $name"
}

expect_failure "a generator failure exports nothing" fail "$T/rl"
expect_failure "exports outside the world are refused" outside "$T/rl"
expect_failure "a directory without the release venv is refused" good "$T/empty"
expect_failure "a PATH without the world bin first is refused" badpath "$T/rl"
expect_failure "a world without the .gui-world marker is refused" nomarker "$T/rl"
expect_failure "a non-executable venv rl is refused" good "$T/norl"
expect_failure "a secret file outside the world is refused" secretout "$T/rl"
FAKE_GEN_OUTSIDE=RINGLEADER_ANTIGRAVITY_SETTINGS expect_failure "an Antigravity settings path outside the world is refused" good "$T/rl"
FAKE_GEN_OUTSIDE=CLAUDE_CONFIG_DIR expect_failure "a Claude config dir outside the world is refused" good "$T/rl"
FAKE_GEN_OUTSIDE=CODEX_HOME expect_failure "a Codex home outside the world is refused" good "$T/rl"
out="$(run_case secretunset "$T/rl" 2>/dev/null)" || { echo "FAIL unset secret file: exited non-zero" >&2; exit 1; }
if [ "$(printf '%s\n' "$out" | tail -n 1)" != "$T/work/.local/sandbox/world/usage-secrets.json" ]; then
  echo "FAIL unset secret file: got '$out'" >&2
  exit 1
fi
echo "ok   a world without a secret file gets one inside the world"

out="$(run_case good "$T/rl" 2>/dev/null)" || { echo "FAIL good world: exited non-zero" >&2; exit 1; }
expected="$(printf '%s\n%s\n%s' sandbox "$T/work/.local/sandbox/world" "$T/work/.local/sandbox/world/usage-secrets.json")"
if [ "$out" != "$expected" ]; then
  echo "FAIL good world: got '$out'" >&2
  exit 1
fi
echo "ok   good world exports the sandbox label, world root and secret file"

out="$(cd "$T/work" && CIRCUS_RINGLEADER_DIR="$T/it's" FAKE_GEN_MODE=good \
  bash -c 'set -euo pipefail; source "$1/scripts/sandbox-env.sh"; python3 -c "import shlex,sys; print(shlex.split(sys.argv[1])[0])" "$CIRCUS_RL"' _ "$REPO" 2>/dev/null)" \
  || { echo "FAIL quoted path: exited non-zero" >&2; exit 1; }
if [ "$out" != "$T/it's/venv/bin/rl" ]; then
  echo "FAIL quoted path: got '$out'" >&2
  exit 1
fi
echo "ok   CIRCUS_RL survives a quote in the release directory path"

mkdir -p "$T/work/staged"
cp -R "$T/rl/venv" "$T/work/staged/venv"
out="$(cd "$T/work" && CIRCUS_RINGLEADER_DIR=staged FAKE_GEN_MODE=good \
  bash -c 'set -euo pipefail; source "$1/scripts/sandbox-env.sh"; printf "%s\n" "$CIRCUS_RL"' _ "$REPO" 2>/dev/null)" \
  || { echo "FAIL relative release directory: exited non-zero" >&2; exit 1; }
if [ "$out" != "$(printf '%q' "$T/work/staged/venv/bin/rl")" ]; then
  echo "FAIL relative release directory: got '$out'" >&2
  exit 1
fi
echo "ok   a relative release directory resolves to an absolute CIRCUS_RL"
expect_failure "a missing release directory is refused" good "$T/missing"

credentials="CLAUDE_CODE_OAUTH_TOKEN OPENROUTER_API_KEY OPENROUTER_MANAGEMENT_KEY FACTORY_API_KEY OPENCODE_API_KEY AI_GATEWAY_API_KEY"
out="$(cd "$T/work" && env CLAUDE_CODE_OAUTH_TOKEN=c OPENROUTER_API_KEY=o OPENROUTER_MANAGEMENT_KEY=m \
  FACTORY_API_KEY=f OPENCODE_API_KEY=k AI_GATEWAY_API_KEY=v RINGLEADER_USAGE_SECRET_FILE=/live/usage-secrets.json \
  CIRCUS_RINGLEADER_DIR="$T/rl" FAKE_GEN_MODE=good FAKE_GEN_SEEN="$T/seen" \
  bash -c 'set -euo pipefail; source "$1/scripts/sandbox-env.sh"; for var in $2; do printf "%s=%s\n" "$var" "${!var-unset}"; done; printf "%s\n" "$RINGLEADER_USAGE_SECRET_FILE"' _ "$REPO" "$credentials" 2>/dev/null)" \
  || { echo "FAIL credentials: exited non-zero" >&2; exit 1; }
expected="$(for var in $credentials; do printf '%s=unset\n' "$var"; done; printf '%s' "$T/work/.local/sandbox/world/usage-secrets.json")"
if [ "$out" != "$expected" ]; then
  echo "FAIL credentials: got '$out'" >&2
  exit 1
fi
seen_expected="$(for var in $credentials RINGLEADER_USAGE_SECRET_FILE; do printf '%s=unset\n' "$var"; done)"
if [ "$(cat "$T/seen")" != "$seen_expected" ]; then
  echo "FAIL credentials: the generator saw '$(cat "$T/seen")'" >&2
  exit 1
fi
echo "ok   provider credentials are unset before the world is built and after"
