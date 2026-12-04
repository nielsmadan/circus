# 0003: The outbox relies on ringleader's revalidation

**Status:** accepted (2026-10-18)

## Context

Decisions are sent after an undo window, possibly from a stale or cached row, and possibly from more than one Circus window or process. Ringleader revalidates every guarded decision under its own locks and refuses one whose session changed (see [0001](0001-spawn-rl-over-the-json-contract.md)).

## Decision

- **The GUI owns the delete grace.** A guarded `rl session delete` acts at once; the 10 s undo window is the outbox's, mirroring the TUI's delete grace.
- **One decision per session in flight, no outer lock, no retry.** Ringleader's operations take their own locks (a second `flock` in the same process would self-deadlock), so the outbox keeps at most one entry per session id and never retries.
- **No outbox persistence.** A crash or an uninterceptable quit drops unsent decisions: nothing happens and the rows return on the next launch.
- **Single instance is not enforced.** A second Circus has its own outbox.
- **Decisions on cached rows are allowed.**

## Consequences

- Replaying stale intent after a restart, the unsafe direction, cannot happen.
- A decision made in two instances is refused or fails rather than applied twice, and a stale cached row can only be refused, because ringleader revalidates `mtime` and fingerprint.
- Dock › Quit and logout, which the close gate cannot intercept, lose unsent decisions; the user sees the rows again.
