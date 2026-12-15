# ADR-0003: Protocol Placement

- Status: Accepted
- Date: 2026-11-30

## Decision

Use a versioned Agent Canvas Domain Protocol internally. Use MCP for tools/context, ACP for optional coding-agent clients, A2A for optional remote independent Agents, and AG-UI only if a remote frontend boundary is introduced.

## Rationale

These protocols solve different problems. Making any one of them the universal internal model would leak transport/provider semantics into project orchestration.

## Consequences

- Adapter translation is explicit and tested.
- MCP calls cannot directly mutate delegation state.
- A2A Task and Artifact objects are mapped rather than stored as the core model.
- VS Code `postMessage` can later be replaced by local IPC without changing domain commands/events.

