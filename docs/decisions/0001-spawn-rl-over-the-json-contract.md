# 0001: Spawn `rl` over the JSON contract

**Status:** accepted (2026-10-18)

## Context

Circus makes destructive decisions (archive, delete, harvest) on sessions that ringleader owns. Ringleader already revalidates each decision against the transcript's `mtime` and fingerprint, refuses running or presence-unknown sessions, checks the lifecycle and takes its own locks. The TUI uses the same operations. Circus could link that logic, reimplement it, talk to a long-running server, or spawn the CLI.

## Decision

Circus spawns `rl` for every read and decision, through the versioned `--json` commands only. It keeps no embedded ringleader logic and no sidecar, never reads `registry.json`, never calls a plain `rl session …` verb (only the guarded form) and has no generic exec. Ringleader's side of this, including the guarded verbs and "one process per call", is in its [JSON contract's design decisions](https://github.com/nielsmadan/ringleader/blob/main/docs/tech/json-contract.md#design-decisions).

The contract is changed on both sides together. Circus pins one ringleader release (`ringleader.json`, `scripts/pins.json`) and checks its golden documents in `src/test/golden/`.

## Consequences

- Every call pays a cold `rl` spawn (about 100–300 ms). It is paid down by ringleader's lazy imports, batched tails, the list cache and prefetch.
- If cold spawns still feel slow, the next lever is a persistent sidecar speaking the same documents over stdin/stdout. It is deliberately not built.
- `src/api/types.ts` is maintained by hand against the goldens. If that starts to cost real time (a larger contract, or a third consumer), ringleader would ship a JSON Schema per document beside `contract-golden.tar.gz`, Circus would generate its types from it, and both sides would validate their goldens against it. The goldens stay either way, since they also catch value drift a schema allows. It is deliberately not built.
- A list row without a valid `mtime` fails the whole list, as in the TUI; Circus has no per-row skip.
