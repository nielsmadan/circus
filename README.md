# Circus

A macOS desktop app for [ringleader](https://github.com/nielsmadan/ringleader). Circus shows the dormant agent sessions ringleader tracks as an inbox: a session list, a reading pane with the end of the transcript, and one-key decisions (harvest and archive, archive, delete, snooze, keep long-term, keep going) with undo, and Today, Snoozed and Kept splits, from which snoozed sessions wake and kept sessions return to the inbox. A Usage tab (⌘4) shows your agent token usage, subscription limits and credit balances per account. Archive and Harvests tabs exist as placeholders. Everything the app knows about sessions comes from ringleader's versioned JSON mode (`--json` on `rl inbox`, `rl data export` and the guarded `rl session` verbs).

Tauri 2, React 19, TypeScript, Rust. Unsigned, no updater; macOS only.

## Requirements

- macOS 12 or later
- Node 24 and pnpm 12.9.0 (`packageManager` in `package.json`)
- rustup (it installs the Rust pinned in `rust-toolchain.toml`), `just`, `lefthook`
- `uv`, `jq` and `gh` (the dev recipes fetch the ringleader release pinned in `ringleader.json`), and [curtaincall](https://github.com/nielsmadan/curtaincall) to check and update that pin
- for real use: nothing else; on first launch Circus offers to install or update ringleader with `uv tool install`

## Quick start

```sh
just setup          # dependencies, git hooks, doctor
just run            # native window against your live sessions, through the installed rl
just sandbox        # native window against a synthetic world; never touches live data
pnpm dev:fake       # plain browser, in-memory fake API, no rl
just build-debug    # src-tauri/target/debug/bundle/macos/Circus.app
```

`pnpm install` fetches the three ShortcutKit packages from the Git commit pinned in `package.json`; Vite compiles their TypeScript sources with Circus. No sibling ShortcutKit checkout or npm release is needed.

`just check` runs everything CI runs. `just doctor` reports missing tools. `just run` starts with onboarding the first time, which installs the pinned ringleader if needed.

## Configuration

`Circus.app` reads `settings.json` from its app config directory (the path appears in the error when `rl` cannot be found; the onboarding screen installs ringleader when it is missing):

```json
{
  "rl_command": ["/Users/me/.local/bin/rl"],
  "terminal_command": ["wezterm", "start", "--", "sh", "-c", "{command}"]
}
```

- `rl_command` — argv array used instead of searching for `rl`.
- `terminal_command` — argv array that replaces the iTerm2 launcher for resume and the triage hand-off; `{command}` inside any element is replaced by the command line to run.

View › Appearance switches between Follow System (the default), Light and Dark. The choice is saved to `preferences.json` in the same directory and applied at the next launch; the app writes that file itself.

Environment variables: `CIRCUS_RL` (command line, wins over settings), `CIRCUS_ENV_LABEL` (shows a badge and enables the sandbox decision guard), `CIRCUS_WORLD_ROOT`, `CIRCUS_RESUME_DRY_RUN=1`. The recipes set the sandbox ones for you.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — process model, contract, usage tab, outbox, close gate, shortcuts, security, performance.
- [`docs/development.md`](docs/development.md) — sandbox world, fake harness, performance procedure, native QA checklist.
- [`AGENTS.md`](AGENTS.md) — rules for coding agents working in this repo.
