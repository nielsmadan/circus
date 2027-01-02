# Development

## Setup

`just setup` installs dependencies (`pnpm install --frozen-lockfile`), the lefthook git hooks, and runs `just doctor`. The doctor checks Node 24, pnpm, cargo, rustup components, lefthook, just, the installed core, DOM and React source entries in `node_modules/@shortcutkit`, git hooks, `uv`, `jq`, `gh` and `curtains` (warnings), the pinned ringleader version and the golden documents (warning only).

`just check` is the gate: prettier, eslint, tsc, vitest, vite build, `cargo fmt --check`, clippy `-D warnings`, cargo test, `just test-scripts` (sandbox environment, screenshot capture and design catalog tests), `manifest-check` (`ringleader.json` agrees with the pin in `scripts/pins.json`), and `catalog-check` (Storybook build and `design/catalog.json` validation). CI runs the same recipe.

ShortcutKit is installed directly from GitHub using Git subdirectory dependencies in `package.json`, all pinned to the same full commit. `pnpm-lock.yaml` records the revision and archive integrity for local and CI installs. The pinned revision ships TypeScript sources without built `dist/` files, so `vite.config.ts` aliases and `tsconfig.json` paths target each installed `src/index.ts`. TypeScript also includes core’s ambient timer declarations from `src/globals.d.ts`. Vite compiles the packages as part of Circus and deduplicates the shared runtimes. Both doctor commands verify the source entries. To upgrade, change all three Git pins together, regenerate the lockfile with `pnpm install`, and run `just check`.

### Per-checkout dev ports (optional, Splashdown)

By default, Vite and Tauri dev listen on `127.0.0.1:1420` and Storybook listens on `127.0.0.1:6006`. All dev commands work without Splashdown.

To avoid port collisions across parallel worktrees, the repo includes an opt-in [`splashdown.toml`](../splashdown.toml) that allocates per-checkout `WEB_DEV_PORT` (`1420`–`1499`) and `STORYBOOK_PORT` (`6006`–`6099`) into `splashdown.env`:

```sh
splash sync
set -a; source splashdown.env; set +a
```

With those variables exported (or loaded by `mise`/`direnv`):

- `pnpm dev` and `pnpm dev:fake` bind Vite and HMR to `127.0.0.1:$WEB_DEV_PORT`.
- `just storybook` (and `pnpm run storybook`) binds Storybook to `127.0.0.1:$STORYBOOK_PORT`.
- `just sandbox` (and `just run`) passes a dev-only `--config` override to `pnpm tauri dev` that aligns `build.devUrl` and `app.security.devCsp` with `127.0.0.1:$WEB_DEV_PORT`, leaving production `csp` in `src-tauri/tauri.conf.json` unchanged.

## The sandbox world

`just sandbox` and `just test-smoke` source `scripts/sandbox-env.sh`, which builds a synthetic world under `.local/sandbox/world` with the pinned release's `python -m ringleader.devtools.gui_world` and exports its environment. `scripts/fetch-ringleader.sh` stages the release once into `.cache/ringleader/<version>/` (the wheel and `contract-golden.tar.gz` checked against the `sha256` and `golden_sha256` pinned in `ringleader.json`, plus a venv with the wheel installed); `CIRCUS_RINGLEADER_DIR` (absolute or relative; the script resolves it) replaces it with another staged directory, such as `just stage-ringleader`'s. The script aborts unless every world variable (`XDG_DATA_HOME`, `XDG_STATE_HOME`, `SESSION_TRACKER_PROJECTS_DIR`, `CODEX_SESSIONS_DIR`, `PI_SESSIONS_DIR`, `FACTORY_HOME_OVERRIDE`, `RINGLEADER_CLAUDE_SETTINGS`, `RINGLEADER_ANTIGRAVITY_SETTINGS`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `RINGLEADER_USAGE_SECRET_FILE`) lies under the world root and `PATH` starts with the world's `bin/`. It also unsets the provider credentials (`CLAUDE_CODE_OAUTH_TOKEN`, `OPENROUTER_API_KEY`, `OPENROUTER_MANAGEMENT_KEY`, `FACTORY_API_KEY`, `OPENCODE_API_KEY`, `AI_GATEWAY_API_KEY`) and `RINGLEADER_USAGE_SECRET_FILE`, then defaults `RINGLEADER_USAGE_SECRET_FILE` to `usage-secrets.json` in the world when the world sets none, so account commands write a world file, not the Keychain.

The world holds:

- a registry of synthetic sessions across several projects, including one running session (fake presence), so refusals for running sessions can be seen;
- a fake harvest model: sessions under `proj-00` harvest as empty, every other project harvests after a short delay (`GUI_WORLD_HARVEST_DELAY`, default 3 s);
- a `claude` stub that exits 97, so the real one can never run;
- dry-run resume (`CIRCUS_RESUME_DRY_RUN=1`): resume and `t` show a "Dry run — would open …" toast, with the command line as the toast's detail, instead of opening iTerm2.

The world is rebuilt on every launch, so a sandbox launch starts without a list cache. The sandbox also sets `CIRCUS_RL` to the staged venv's `rl`, `CIRCUS_ENV_LABEL=sandbox` (SANDBOX badge, decision guard) and `CIRCUS_WORLD_ROOT`.

`just test-smoke` runs `golden-check`, then the ignored Rust test `contract_smoke` against real `rl` in the world. Never run `rl` or `python -m ringleader` outside these recipes.

## The fake harness

`pnpm dev:fake` serves the whole workspace in a plain browser over the in-memory API in `src/dev/memoryApi.ts`. It includes the Inbox filters, Snoozed and Kept destinations, the conversation reader and all eight decisions with undo, multi-selection, Overview, Usage, dry-run resume and triage hand-off, the palette and the setup screen. Use it with agent-browser for browser QA. It runs without Tauri or `rl`.

The fake decides as the guarded `rl session` verbs do, so QA in the harness sees real outcomes: archive, delete and harvest are refused without a five-field numeric fingerprint (the synthetic rows carry real-shaped ones), then for a lifecycle block (`cannot <action> …`), a session that left the registry or a changed `mtime`, then for a running or presence-unknown session, in that order; keep, keep going, unkeep and wake on a missing session are `failed`; keep moves a session into `kept` and unkeep moves it back, clearing its snooze and reviewed mark, while unkeep of a session that is not kept is `ok` with `wrote: false`; snooze moves a session into `snoozed` and wake moves it back, clearing the snooze and the reviewed mark (`ok`, `wrote: false` when it is not snoozed), and a snooze whose time has passed is listed as a woke inbox row; every 50th synthetic session starts kept and every 100th starts snoozed, a fifth of those with no wake date; a snooze without `until` is rejected as `invalid_argument` the way Rust rejects it, and an unparsable, offset-less or past `until` is refused.

Home is `/u`, and the synthetic projects use five folder layouts so every sidebar view has something to show: repos cloned twice (`/u/wrksp/proj-NN/dev1`, `dev2`), packages of one monorepo (`/u/wrksp/mono/packages/proj-NN`), plain local repos (`/u/work/proj-NN`), folders outside git (`/u/notes/proj-NN`) and repos outside home (`/opt/src/proj-NN`); about one session in a hundred has no folder.

- `VITE_FAKE_ROWS` — synthetic row count (default 2000)
- `VITE_FAKE_LATENCY_MS` — simulated latency per call (default 150)
- `VITE_FAKE_CACHE=0` — start without a cached list (default: a cache is available, so the first paint comes from it)
- `VITE_FAKE_SETUP=missing|too_old|outdated|current` — start on the setup screen with that install state (default: onboarded and current)
- `window.circusFake.requestClose()` — simulate a window close request (with 450 s left) to see the "Finishing N changes…" overlay with a pending decision

Example: `VITE_FAKE_ROWS=5000 VITE_FAKE_LATENCY_MS=0 pnpm dev:fake`.

QA each Inbox behavior in the harness:

- `j`/`k` and arrows, `/` search, Tab and ⇧Tab split cycling from list focus, F6 and ⇧F6 regions, Esc back and regular keyboard behavior in native controls.
- The Repos, Folders, Tree and Dates groupings, each with its remembered scope. Drag, arrow-step and double-click the rail divider. Resize across 1100 px during a drag, then reopen the compact drawer, verify its Tab trap and close it with Esc.
- `e`, ⇧E, `#`, `h` (dialog: typed text, picker, presets, ⌘Enter), `s`, `r`, each followed by `z` within the window, and again after the window to see the row stay hidden;
- the Today and Snoozed splits: Today lists the rows active today and moves on with the next day's list; a row snoozed with `h` appears in Snoozed with its wake time; `w` (and the reading pane's Wake now) sends it back to the inbox, `z` undoes, `h` re-snoozes; `w` on an inbox row and `s`/`r` on a snoozed row are refused with a toast;
- the Kept split: a row kept with `s` appears there newest first; `u` (and the reading pane's Return to inbox) sends it back to Recent/All, `z` undoes; `u` on an inbox row and `h`/`s`/`r` on a kept row are refused with a toast;
- `o` / Enter: dry-run toast;
- selection: click, ⌘-click (and ⌘-click deselecting the last row), ⇧-click, ⇧J/⇧K and ⇧↓/⇧↑, Home/End and ⇧Home/⇧End, ⌘A in the list and in the search box or palette, Esc clearing the selection first, double-click resuming; `x` selects, ⇧8 selects all; a decision on several rows: confirm dialog for archive/delete, one batch toast, `z` undoes the unsent members;
- `t`, the agent picker and dry-run hand-off. In Overview, try the next-step buttons and the return to a filtered queue.
- Reader Details and More, all applicable actions and undo, a single mark off the cursor and multi-selection. Keep a mark while closing More with Esc, then check focus after dismissing a confirmation.
- ⌘K palette and its commands, and ⌘1–⌘4 destinations. Leave the queue for Overview or Usage and verify its query, marks and scroll survive the return.
- Usage (⌘4) has Local periods, grouping and UTC charts, per-account Refresh, stale and diagnostic cards, and hidden accounts. Set a card to 1 min under ⋯ → Auto-refresh… and watch its "As of" time advance without clicking, also while another destination is shown; pick an interval in the "+" dialog and check the new card's footer. The fake Droid account is rate-limited on every fetch, so its retries show "Out of date". Exercise the add, edit and remove flows and Codex sign-in dry run. Verify Usage retains its section, period and report across navigation and resizing.
- `window.circusFake.requestClose()` with one pending decision: overlay, "Discard unsent".

### Design catalog

`just storybook` serves every screen and state over the same fake world, with a theme toolbar and the capture viewports. See [`design/workbench.md`](design/workbench.md).

### Screenshot replay

With `agent-browser`, its headless Chromium and Python 3.9 or later installed, run the capture command from the checkout. Choose a new output directory outside the checkout.

```sh
timeout 900 python3 scripts/design/capture.py /tmp/circus-gallery
```

The command starts and closes its own loopback fake server and browser session. It freezes the browser's wall clock, selects the same synthetic session for each image, and captures wide (1440 × 960) and compact (900 × 560) in both themes, plus the compact drawer in both themes. Open the output's `index.html`. The manifest records the revision, whether the working copy was dirty, the selected session ID, viewport measurements, image hashes and browser errors. Run again into a new directory to compare hashes on the same host.

Pass `--fixture synthetic --baseline /path/to/before` to compare against captures of `claude-code:s1856` from the default 2,000-row fake world. The baseline directory needs four PNGs named `1440-960-dark.png`, `1440-960-light.png`, `900-560-dark.png` and `900-560-light.png` and a `manifest.json` identifying the same session in each image. The command checks these files before capture. The drawer images are additional current views.

Current manifests use a `scenes` array whose entries contain `image` and `selected_id`. The original list-shaped manifests are also accepted: each entry has `image` and a singleton `selected` array. Older galleries that record only headings cannot establish session identity. A faithful replay needs the exact captured source state, including any local changes; the recorded commit alone cannot reproduce a dirty capture. If that state is unavailable, either start a fresh comparison or add each image's `selected_id` after independently verifying it from the saved capture data. A heading or filename alone is insufficient; keep the original images when migrating their manifest.

For focused browser QA, start `VITE_FAKE_FIXTURE=visual pnpm dev:fake`. Open the URL with a `scene` query parameter to vary the fixture. Use real browser time for outbox and undo tests.

| Scene              | Expected behavior                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `legacy`           | Parked destinations are absent and Overview shows legacy Waking soon rows.                                |
| `no-home`          | The queue loads and Overview reports that summary data is unavailable.                                    |
| `loading`          | The list starts uncached and loads after at least three seconds.                                          |
| `error`            | Initial list and scan fail. Retry loads the workspace.                                                    |
| `empty`            | The list and Overview show empty states.                                                                  |
| `stale`            | The first tail response is older than its row. Select a different row and return to fetch a current tail. |
| `truncated`        | The tail shows an excerpt with the truncation notice.                                                     |
| `tail-error`       | The reader shows the conversation error and its details.                                                  |
| `tail-unavailable` | The reader shows that the transcript is unavailable.                                                      |
| `long`             | The first row has long labels, several badges and long details for checking compact overflow.             |

Component tests cover additional response combinations, including a parked key disappearing during use and a failed refresh with an existing stale tail. The fixture and clock apply only to the fake browser workflow.

## Performance

Targets:

- `j`/`k` keypress-to-paint under 16 ms at 2 000 rows
- a prefetched tail shown within one frame of its selection
- cold first paint from the list cache under 300 ms after the window is shown

Measure in the fake harness (dev-only marks from `src/inbox/perfMarks.ts`, absent from the production bundle):

1. Run `pnpm dev:fake` and open it with agent-browser.
2. With the session list focused, let the initial tail prefetch land. Hold or repeat `j` and record host load while sampling.
3. Read `performance.getEntriesByType('measure')` through agent-browser's JS evaluation. Keep the raw `select-to-paint:*` and `select-to-pane:*` entries and take their medians. Match measures by session ID to verify that a prefetched pane lands in the same frame as the selection.
4. Reload with the cache on (`VITE_FAKE_CACHE` unset). Use a browser init script with a `MutationObserver` for the first session row and measure from `performance.timeOrigin`. Confirm that row appeared with "Cached · refreshing…". In `Circus.app`, relaunch after one successful list and look for the cached row and chip before the live list lands.

Budget tests: `pnpm test` runs every `*.perf.test.ts*` (derive chain, `indexRows`, `parseSnooze`, one `j` keypress re-render count) in a second vitest pass with `--no-file-parallelism`, after the rest of the suite, so sibling test workers do not compete for the CPU they measure. Ringleader's budgets are in its `tests/test_contract_perf.py` (`uv run python -m pytest tests/test_contract_perf.py` there). The thresholds are requirements: when a change fails one, fix the code rather than the number. A wall-clock budget sits at about twice the slowest median CI has recorded for unchanged code.

## Changing the contract

1. Change ringleader's `docs/tech/json-contract.md`, implementation and golden documents (`tests/golden/contract-*.json`) there.
2. `just stage-ringleader <checkout>` (it runs ringleader's `scripts/vendored.py vendor` and `uv build`, which packs the working tree, so stage a clean export of a commit, e.g. `git archive <commit>` into a temporary directory, not a checkout with uncommitted edits), then run the recipes below with `CIRCUS_RINGLEADER_DIR=$PWD/.cache/ringleader/checkout`.
3. Run `just sync-golden` here; update `src/api/types.ts`, the Rust `Envelope` and fixtures if the version or shapes changed.
4. Run `just check` and `just test-smoke`. `just golden-check` fails when the copies drift. While the goldens come from an unreleased checkout, `just golden-check` and `just test-smoke` fail against the pinned release; run the smoke test against the staged checkout with `CIRCUS_RINGLEADER_DIR`. The checkout's `pyproject.toml` version must meet `setup::USAGE_MINIMUM`, or the Usage gate refuses it and the smoke test's usage assertions fail.
5. Once ringleader tags the release, `just update-ringleader` (or `just update-ringleader <version>`), which pins it in `scripts/pins.json`, copies it into `ringleader.json` and runs `just sync-golden`. Raise `minimum` in `ringleader.json` if circus now depends on the change, then rerun `just golden-check` without the override. `just check-ringleader` reports whether a newer release is out.

## User-run native QA

These need the native window and are run by hand; agents do not run them. Use the SANDBOX app for decisions and quitting; use `Circus.app` only for the last items.

1. `just sandbox` opens a window titled Circus with the SANDBOX badge and the session list.
2. `e`, ⇧E, `#`, `h`, `s`, `r` each hide the row with a toast, and `z` brings it back inside the window.
3. ⌘K opens the palette; Esc closes it.
4. `o` shows the "Dry run — would open …" toast; its detail is the `rl resume …` command line.
5. With a pending decision, ⌘Q and the red button show "Finishing…" and quit after it completes.
6. With a pending decision, Dock › Quit quits at once; the row is back on the next launch.
7. `just build-debug` produces `src-tauri/target/debug/bundle/macos/Circus.app` (unsigned).
8. One real resume from `Circus.app`, without `CIRCUS_RESUME_DRY_RUN`, against the `rl` onboarding installed: iTerm2 opens and macOS prompts for Automation. Denying it shows the hint naming System Settings › Privacy & Security › Automation.
9. Relaunch `Circus.app` after a successful list: the list paints immediately with the "Cached · refreshing…" chip, which disappears when the live list lands.
10. Hold `j` over a long list: it scrolls smoothly and the reading pane follows.
11. ⌘A in the SANDBOX app's session list selects every row; with the search box focused it selects the search text.
12. View › Appearance: Light and Dark switch the title bar, the menus and the whole UI at once, and exactly one item stays checked, including after clicking the checked one. With Follow System, toggling System Settings › Appearance switches the app live. The choice survives a relaunch, and a choice made in the SANDBOX app does not change `Circus.app`.
13. In SANDBOX, open Usage (⌘4). Check Local token usage and the Subscription and Token accounts. Add an account with a dummy key, edit, remove and unhide it. Confirm the world secret file receives the changes and Codex Sign in shows the dry-run toast. In `Circus.app`, refresh each real provider and check that its console link opens in the browser. Leave the window in the background for a few minutes and check that the cards' "As of" times advance on their auto-refresh interval.
14. Onboarding in `Circus.app` with a fresh `setup.json`: the setup screen says which ringleader it will use; Install (or Update) installs the pinned release; Start runs the presence step and, if ticked, skills and hooks, then opens the Inbox. If the presence step fails, the Inbox opens with a warning toast and the presence banner offers the retry.
15. Resize SANDBOX to the minimum window size in both theme settings. Check the conversation and Session details, open Navigation, tab through the drawer and press Esc to return to its opener. Widen it again with the drawer open and verify focus returns to the rail. In a wide window, start a rail drag, narrow the window and widen it again to verify the saved width returns.
16. In SANDBOX, Tab to Time filter and open the select with Space. Use the arrow keys to highlight another filter while the session cursor stays put. Press Enter to commit and verify the filter takes effect and the cursor moves to the first row when the queue has results. Repeat with Group sessions by. Check that the arrow keys stay inside the open select, then commit a different grouping and verify the rail updates.
