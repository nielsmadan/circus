# Docs overview

Circus is a macOS app over ringleader's session inbox; [`../README.md`](../README.md) covers what it does, requirements and configuration.

| When you need to                                                                      | Read                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change the Rust/TypeScript boundary, the outbox, the close gate, onboarding or resume | [`architecture.md`](architecture.md)                                                                                                                                                                            |
| Know where settings, preferences, setup answers and the list cache live               | [`architecture.md#state-and-persistence`](architecture.md#state-and-persistence)                                                                                                                                |
| Run the sandbox or the fake harness, QA a change, measure performance                 | [`development.md`](development.md)                                                                                                                                                                              |
| Browse, add or prototype UI screens and states in Storybook                           | [`design/workbench.md`](design/workbench.md)                                                                                                                                                                    |
| Change what `rl` prints or accepts                                                    | ringleader's [`docs/tech/json-contract.md`](https://github.com/nielsmadan/ringleader/blob/main/docs/tech/json-contract.md), then [`development.md#changing-the-contract`](development.md#changing-the-contract) |
| Know why a rule exists before proposing to change it                                  | [`decisions/`](decisions/)                                                                                                                                                                                      |

## Decisions

- [0001](decisions/0001-spawn-rl-over-the-json-contract.md): spawn `rl` over the JSON contract; no embedded logic, no sidecar.
- [0002](decisions/0002-raw-bytes-ipc.md): pass `rl` output to the webview as raw bytes.
- [0003](decisions/0003-outbox-relies-on-ringleader-revalidation.md): the outbox relies on ringleader's revalidation; no persistence, no retry.

Add a decision as the next `NNNN-slug.md`. Never rewrite an accepted one: supersede it and link both ways.

## Open work

Open work is tracked as tasks in the cadet project `circus` (`cadet project ls`), not in these docs.
