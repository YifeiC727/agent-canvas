# ADR-0004: Event-sourced State

- Status: Accepted
- Date: 2026-11-30

## Decision

Use an append-only SQLite Event Store as the operational fact source. Conversations, Canvas, activity, and status are rebuildable projections. Keep human-reviewable project definitions and accepted decisions in versionable YAML/Markdown exports.

## Rationale

Multi-Agent execution is asynchronous and failure-prone. Mutable JSON snapshots cannot reliably explain races, recover interrupted Runs, deduplicate commands, or prove why a state exists.

## Consequences

- Commands append events transactionally before projections update.
- Events carry version, sequence, correlation, causation, and aggregate revision.
- Snapshot files are caches/exports, not operational truth.
- Migration and replay tests are required.
- High-frequency deltas may be compacted, but completed messages and material activity remain durable.

