# 0002: Pass `rl` output to the webview as raw bytes

**Status:** accepted (2026-10-18)

## Context

`rl inbox --json` lists run to thousands of rows. The documents cross from Rust to the webview on every list, scan and tails call, and first paint and `j`/`k` latency have budgets (see [Performance](../architecture.md#performance)).

## Decision

Rust returns `rl` stdout unchanged as `tauri::ipc::Response` (an `ArrayBuffer` in JS). It deserializes only a minimal `Envelope` (`kind`, `version`) to reject an unexpected document, and types the requests, not the responses. The webview decodes once with `TextDecoder` and `JSON.parse`; `src/api/types.ts` is the only typed consumer.

## Consequences

- No `serde_json::Value` round-trip in Rust: deserializing a large tree and serializing it again would cost more than the single `JSON.parse` in the webview.
- Field-level validation of responses happens only in tests (the goldens), not at runtime.
- The list cache stores the same bytes, so a cached first paint takes the same path as a live list.
