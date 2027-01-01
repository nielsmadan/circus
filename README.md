# Circus

A macOS desktop app for the dormant agent sessions tracked by ringleader. [ringleader](https://github.com/nielsmadan/ringleader)

Circus opens in the Inbox, with a searchable session queue, a conversation reader and one-key decisions with undo. Filter by Today, Recent, Woke or All, or group sessions by repo, folder, tree or date. Snoozed and Kept have their own destinations and need ringleader 0.3.0 or later. Overview shows counts and next steps, and Usage (⌘4) shows token usage, subscription limits and credit balances. Archive and Harvests are placeholders.

The navigation rail is resizable in wide windows. In compact windows, use the Navigation button to open the drawer. F6 and ⇧F6 move between workspace regions. The reader shows the actions for the current selection and keeps full session metadata under Session details.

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

- Which doc to read, the decision records and where open work is tracked. [Docs overview](docs/overview.md)
- Process model, contract handling, workspace, outbox, close gate, state, shortcuts, security and performance. [Architecture](docs/architecture.md)
- Sandbox world, fake harness, screenshot replay, performance procedure and native QA checklist. [Development](docs/development.md)
- Storybook design catalog: screens, states, fixtures, coverage and how to find a past design. [Design workbench](docs/design/workbench.md)
- Rules for coding agents, generated into the untracked `AGENTS.md`. [Agent instructions](loadout/instructions/main.md)

## License

[MIT](LICENSE)
