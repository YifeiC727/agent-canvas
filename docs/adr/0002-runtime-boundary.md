# ADR-0002: Runtime Boundary

- Status: Accepted
- Date: 2026-11-30

## Decision

Codex app-server is the default target Runtime Adapter. `codex exec --json` remains a prototype/batch adapter. OpenAI Agents SDK and future ACP adapters must implement the same Runtime contract.

## Rationale

Agent Canvas needs persistent threads, streamed events, interruption, approval requests, cancellation, resume, and lifecycle control. A one-shot CLI process is not an adequate product boundary.

## Consequences

- Provider wire events terminate at the adapter.
- Core and UI consume normalized Runtime Events.
- Runtime Adapter contract tests are mandatory.
- Runtime authentication and subscription/API entitlement remain adapter concerns.
- Existing direct CLI discovery code will be retired after app-server parity is proven.

