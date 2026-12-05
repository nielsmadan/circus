#!/usr/bin/env bash
# Stages the ringleader release pinned in ringleader.json into .cache/ringleader/<version>/ and prints that directory.
set -euo pipefail
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
manifest="$repo_root/ringleader.json"
repository="$(jq -r .repository "$manifest")"
version="$(jq -r .latest "$manifest")"
wheel="$(jq -r .wheel "$manifest")"
pinned="$(jq -r .sha256 "$manifest")"
golden="contract-golden.tar.gz"
golden_pinned="$(jq -r '.golden_sha256 // ""' "$manifest")"
dir="$repo_root/.cache/ringleader/$version"

if [ ! -x "$dir/venv/bin/rl" ]; then
  [ "${#pinned}" -eq 64 ] && [ "${#golden_pinned}" -eq 64 ] || { echo "ringleader.json lacks the wheel or golden sha256 for $version; run: just update-ringleader $version" >&2; exit 1; }
  rm -rf "$dir.partial"
  mkdir -p "$dir.partial"
  gh release download "v$version" --repo "$repository" --dir "$dir.partial" \
    --pattern "$wheel" --pattern "$golden" >&2
  printf '%s  %s\n' "$pinned" "$wheel" "$golden_pinned" "$golden" \
    | (cd "$dir.partial" && shasum -a 256 --strict -c - >&2) \
    || { echo "fetch-ringleader: a downloaded asset does not match its pinned sha256" >&2; exit 1; }
  rm -rf "$dir"
  mv "$dir.partial" "$dir"
  # venv scripts embed their interpreter's absolute path, so build it where it will stay
  "$repo_root/scripts/ringleader-venv.sh" "$dir/venv" "$dir/$wheel"
fi
printf '%s\n' "$dir"
