# Sourced from the repo root by recipes running `set -euo pipefail`; builds the synthetic world.
RL_DIR="${CIRCUS_RINGLEADER_DIR:-}"
[ -n "$RL_DIR" ] || RL_DIR="$(scripts/fetch-ringleader.sh)" || { echo "sandbox: could not stage the pinned ringleader release" >&2; exit 1; }
RL_DIR="$(cd "$RL_DIR" 2>/dev/null && pwd -P)" || { echo "sandbox: ${CIRCUS_RINGLEADER_DIR:-the staged release} is not a directory" >&2; exit 1; }
[ -x "$RL_DIR/venv/bin/python" ] || { echo "sandbox: $RL_DIR/venv/bin/python is not executable (set CIRCUS_RINGLEADER_DIR to a staged release)" >&2; exit 1; }
mkdir -p "$PWD/.local/sandbox"
WORLD="$(cd "$PWD/.local/sandbox" && pwd -P)/world"
unset OPENCODE_DB RINGLEADER_VENDOR_DIR RINGLEADER_USAGE_SECRET_FILE
unset CLAUDE_CODE_OAUTH_TOKEN OPENROUTER_API_KEY OPENROUTER_MANAGEMENT_KEY FACTORY_API_KEY OPENCODE_API_KEY AI_GATEWAY_API_KEY
exports="$("$RL_DIR/venv/bin/python" -m ringleader.devtools.gui_world --root "$WORLD" --exports)" \
  || { echo "sandbox: the world generator failed; nothing exported" >&2; exit 1; }
eval "$exports"
# a release whose world exports no secret file would otherwise fall back to the Keychain
export RINGLEADER_USAGE_SECRET_FILE="${RINGLEADER_USAGE_SECRET_FILE:-$WORLD/usage-secrets.json}"
for var in XDG_DATA_HOME XDG_STATE_HOME SESSION_TRACKER_PROJECTS_DIR CODEX_SESSIONS_DIR PI_SESSIONS_DIR FACTORY_HOME_OVERRIDE RINGLEADER_CLAUDE_SETTINGS RINGLEADER_ANTIGRAVITY_SETTINGS CLAUDE_CONFIG_DIR CODEX_HOME RINGLEADER_USAGE_SECRET_FILE; do
  value="${!var:-}"
  case "$value" in
    "$WORLD"/*) ;;
    *) echo "sandbox: $var is not inside $WORLD (got '${value}')" >&2; exit 1 ;;
  esac
done
case "$PATH" in
  "$WORLD/bin:"*) ;;
  *) echo "sandbox: PATH does not start with $WORLD/bin" >&2; exit 1 ;;
esac
[ -e "$WORLD/.gui-world" ] || { echo "sandbox: $WORLD/.gui-world is missing" >&2; exit 1; }
[ -x "$RL_DIR/venv/bin/rl" ] || { echo "sandbox: $RL_DIR/venv/bin/rl is not executable" >&2; exit 1; }
CIRCUS_RL="$(printf '%q' "$RL_DIR/venv/bin/rl")"
export CIRCUS_RL
export CIRCUS_ENV_LABEL=sandbox
export CIRCUS_WORLD_ROOT="$WORLD"
export CIRCUS_RESUME_DRY_RUN=1
