# ADR 0007: Semantic collaboration graph and deferred generic Tasks

Status: Accepted  
Date: 2026-12-01

## Context

A visual Canvas can easily degrade into decorative cards and lines whose state is unrelated to actual Agent execution. Generic Task cards overlap with Delegation, while blank Artifact cards lack content, provenance, or consumers. Spatial adjacency alone cannot safely authorize communication or context sharing.

## Decision

Treat Canvas as an event-derived operational graph.

- Direct work uses Session and Run.
- Cross-Agent work uses Delegation and Run attempts.
- A generic Task/Work Item is deferred until backlog, decomposition, dependency, or scheduling requirements are proven.
- Artifacts enter through attach/import, Run production, or promotion of real output; blank Artifacts are invalid.
- Persisted edges represent either executable collaboration policy, active/historical Delegation, or information lineage.
- Agent position is view state and has no permission or context semantics.
- Default Canvas emphasizes active collaboration; historical and lineage graphs are filtered/on-demand views.

## Consequences

- The UI cannot create an unlabeled decorative edge.
- A policy edge may constrain or route future Delegations, but never silently shares private Session data.
- A Delegation edge opens the real work contract and controls.
- Terminal work is archived from the active view rather than deleted from audit history.
- The product avoids synchronizing Task and Delegation state before a distinct Task aggregate is justified.

Detailed lifecycle and interaction rules live in `docs/product/task-artifact-and-graph-model.md`.

