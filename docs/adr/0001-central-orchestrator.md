# ADR-0001: Central Orchestrator

- Status: Accepted
- Date: 2026-11-30

## Decision

Agent Canvas owns a central Orchestrator. Agents may propose delegation, but cannot directly create another Agent run or establish collaboration truth through model text.

## Rationale

The product must answer who requested work, who executed it, what context crossed the boundary, what permissions applied, and where the result went. A free mesh makes these properties difficult to audit and secure.

## Consequences

- Delegations are durable domain aggregates.
- All target Runs are created by the Scheduler.
- Agent-to-Agent context crosses through a typed Handoff Packet.
- Orchestrator policies control concurrency, budget, cancellation, and routing.
- A future decentralized/remote Agent can be represented through an A2A gateway without changing internal truth.

