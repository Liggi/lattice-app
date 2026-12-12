---
name: record-cassette
description: Record real Claude CLI sessions as cassette test fixtures. Use when adding new cassette recordings, re-recording stale fixtures after CLI updates, or capturing a new interaction pattern for regression testing.
---

# Record Cassette

Record real Claude CLI sessions as JSONL cassette fixtures under `test/cassettes/` using `scripts/record-cassette.ts`.

## Choosing What to Record

Cassettes should reflect real production usage rather than toy inputs: check existing fixtures in `test/cassettes/` first, and model new prompts on real sessions so recordings exercise realistic tool chains, content sizes, and event sequences (simple text, single tool round-trip, extended thinking, multi-tool exploration, search, and code edit).

## Judgment & Verification Rules

- **Keep recordings environment-independent:** run with `--strict-mcp-config` (default in the script) so no local MCP servers leak into fixtures.
- **Do not hand-craft cassettes:** the purpose of a cassette is authentic CLI output; use `FakeAdapter` when a unit test needs a contrived event shape or error injection.
- **Inspect the recorded event sequence before keeping it:** verify each `stdout` record contains the intended `text`, `thinking`, `tool_use`, and `tool_result` blocks and that the turn terminated cleanly.
- **Revert workspace edits immediately:** if the recorded prompt invoked `Edit` or `Write`, restore modified repo files right after recording so fixtures do not leave stray diffs.
- **Verify replay:** run `npx vitest run test/server/cassette-replay.test.ts` before committing the new cassette.
- **Name by interaction pattern:** name the file after the protocol pattern exercised (e.g. `code-exploration`), not the prompt wording.
