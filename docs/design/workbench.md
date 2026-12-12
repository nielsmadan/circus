# Design workbench

The Storybook catalog renders Circus's real React screens and components over the in-memory fake API, so people and agents can browse every screen and state, compare them and prototype changes without Tauri or `rl`. The inventory in [`design/catalog.json`](../../design/catalog.json) gives each surface a stable ID, its sources, its stories and its coverage gaps.

## Commands

| Task                                                         | Command                                         |
| ------------------------------------------------------------ | ----------------------------------------------- |
| Browse the catalog at `http://127.0.0.1:6006`                | `just storybook`                                |
| Build it into `storybook-static/` and validate the inventory | `just catalog-check` (part of `just check`)     |
| List surfaces, or only gaps                                  | `just catalog list [--status uncovered]`        |
| Sources and story links for one surface                      | `just catalog show dialog.snooze [--base URL]`  |
| Commits that edited a surface's sources                      | `just catalog history screen.overview [REVS]`   |
| Open one story without the manager UI, in a theme            | `/iframe.html?id=<story-id>&globals=theme:dark` |

`catalog check` fails when a covered surface lists no stories, a story or source path does not resolve, a gap has no reason, or a built story belongs to no surface. Story IDs come from Storybook's generated `storybook-static/index.json`; the inventory records intent and gaps, not a copy of that index.

## Who and what it is for

Circus is a keyboard-first macOS utility for one person working through dormant agent sessions: read a session, decide with one key (harvest and archive, snooze, keep, delete), undo, move on. Usage is a secondary destination for token and subscription limits.

Conventions, derived from the current code:

- Restrained, dense desktop utility. The three-pane workspace (rail, queue, reader) fills the window. Chrome stays quiet and content is primary.
- Type: Tailwind's default system sans; `text-sm` for body and controls and `text-xs` for metadata and badges, with occasional `text-lg`/`text-xl` headings. The reader shows a transcript as labelled User and Assistant turns in `text-sm` sans, at most 75 characters wide, with fenced code in `font-mono` (`src/inbox/turns.ts` parses rl's `## USER` / `## ASSISTANT` markers).
- Colour: white and `neutral-950` bases with green-grey neutrals for borders, secondary text and selection (`#d6dfd8`/`#2e3936` borders, `#56685f`/`#aebfb5` text, `#dce9df`/`#263b31` selected rows and destinations). One dark green primary button, one destructive fill, one green selection fill and the muted text colour come from `src/ui/colors.ts`, dialogs and setup included. Amber for the `unfinished` badge, blue only for usage meters and update notices, red only for destructive confirmation.
- Both themes come only from Tailwind's media `dark:` variant; every new surface needs its `dark:` classes.
- Rows lead with the title. The second line holds status (hidden while `unclassified`), one badge plus a `+N` count, project and agent; a destination's own badge (snoozed, kept) is dropped, and Snoozed rows show the wake time instead of the age. Counts read as loading, not zero, until the first list lands.
- Buttons show their single-key shortcut (`Snooze H`). Decisions toast with Undo; bulk archive and delete confirm in a modal. F6 moves between regions, and Esc backs out.
- Proposal, not yet adopted: the green-grey literals repeat across files and could become Tailwind `@theme` tokens.

## How the catalog is wired

- `.storybook/main.ts`: Storybook 11 with `@storybook/react-vite`, reusing `vite.config.ts` (React, Tailwind, shortcutkit aliases). Its `themeToggle` plugin rewrites the `dark:` variant of `src/index.css`, in Storybook only, from `prefers-color-scheme` to `[data-theme='dark']`, so the toolbar can switch themes. Shipping CSS is unchanged.
- `.storybook/preview.tsx`: loads `src/index.css`, pins the clock with `scripts/design/clock.js` (2026-11-24T13:00Z, the same clock `capture.py` uses), provides a fresh shortcut registry per story, and defines the viewports `wide` (1440 × 960, the capture size), `window` (1440 × 900, the native default) and `compact` (900 × 560, the native minimum). Stories open at `wide` in the light theme.
- `.storybook/react-vite.d.ts`: the app tsconfig maps `@storybook/react-vite` to `@storybook/react`'s types, because the framework's own declarations pull in Node timer types that break `@shortcutkit/core`'s timer globals. `.storybook/main.ts` is checked by `tsconfig.node.json` against the real types.
- Fixtures: `src/dev/fakeWorld.ts` builds the same world as `pnpm dev:fake` (2,000 synthetic rows, the visual fixture's five readable sessions and its scenes) and is shared by `src/main.tsx` and the stories. No story reads app data, invokes Tauri or spawns `rl`.
- Screen stories live in `src/design/` (`Screens/Inbox`, `Screens/Workspace`, `Screens/Usage`, `Screens/Setup`). Each mounts the whole `App` over its own fake world. Play functions select `claude-code:s0` and drive the real controls (keys, clicks) to reach dialogs, toasts and destinations. Component stories sit next to their component (`*.stories.tsx`) with titles under `Components/`.
- Substituted behaviour is local to a story. `FinishingOverlay` replaces `decide` with a call that never settles, so the overlay stays open. `Loading` uses an hour of latency.

## Preview boundary and fidelity

The catalog is the webview only. Native menus, View › Appearance, window chrome, the close gate's Rust side, Keychain and terminal launches are not in it; check those with `just sandbox` (inventory entry `native.shell`).

Fidelity checked at onboarding: `Screens/Inbox/Populated` at 1440 × 960 is pixel-identical to the fake app captured the way `capture.py` does it (visual fixture, pinned clock, `TZ=Europe/Berlin`, session `s0`), in both themes. Other stories were inspected by eye in a headless Chromium. Dates and clock times render in the viewer's time zone, so a browser outside Europe/Berlin shows different times ("As of 01:58 PM", "Circus quits at …"). Launch the browser with `TZ=Europe/Berlin` when comparing captures.

Play functions run when a story opens but are not yet run as tests; `catalog-check` proves that stories build and resolve, not that each play reaches its state.

## Coverage

`just catalog list` is the current answer. At onboarding, 19 surfaces were covered by 35 stories and 7 were listed as gaps: the rail's folder, tree and date groupings, the reader's More disclosure, the out-of-date tail, the replace-key dialog, the Usage update notice, setup while installing, and the native shell. Keep IDs stable across renames, and mark a removed surface `uncovered` with a reason rather than reusing its ID.

## Publication and history

The catalog is local only, by decision; nothing is published online. The baseline is the commit that added `design/catalog.json` (`git log --diff-filter=A --format=%H -- design/catalog.json`). Earlier commits have no catalog.

To see the design at a commit, rebuild it in a separate worktree. The rebuild is new evidence, not the original render:

```sh
git worktree add --detach "$TMPDIR/circus-at" <sha>
cd "$TMPDIR/circus-at" && pnpm install --frozen-lockfile && pnpm run build-storybook
python3 -m http.server 6107 --bind 127.0.0.1 --directory storybook-static
```

`just catalog history <id>` lists the commits that edited a surface's sources. That is the set of candidates for a visible change; only comparing renders of two revisions shows whether it actually changed.
