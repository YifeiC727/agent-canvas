# Architecture Decision Records

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-central-orchestrator.md) | Central Orchestrator instead of a free Agent mesh | Accepted |
| [0002](0002-runtime-boundary.md) | Codex app-server as the default target Runtime | Accepted |
| [0003](0003-protocol-placement.md) | Internal protocol with MCP/ACP/A2A at explicit edges | Accepted |
| [0004](0004-event-sourced-state.md) | Append-only Event Store and derived projections | Accepted |
| [0005](0005-tool-permission-broker.md) | Host-owned Tool Gateway and Permission Broker | Accepted |
| [0006](0006-process-and-auth-boundary.md) | In-process Core, child Runtime, and supported credential boundaries | Accepted |
| [0007](0007-semantic-collaboration-graph.md) | Semantic operational graph; defer generic Tasks and blank Artifacts | Accepted |

Accepted means the direction is frozen for the next core refactor. Implementation details can evolve without violating the decision and consequences recorded in each ADR.

See also [architecture choices](../architecture/architecture-choices.md) and the [development sequence](../architecture/development-sequence.md).

