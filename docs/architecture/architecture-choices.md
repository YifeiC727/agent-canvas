# Architecture Choices

Status: Accepted baseline unless marked Deferred  
Date: 2026-11-30

## Decision matrix

| Concern | Alternatives considered | Chosen | Why |
|---|---|---|---|
| Multi-Agent topology | Free Agent mesh; manager Agent; deterministic central Orchestrator | Deterministic central Orchestrator | Auditable routing, permission enforcement, cancellation, budgets, and truthful collaboration state |
| Direct conversation | Orchestrator relays every message; user talks directly to selected Agent | Direct selected-Agent Session, infrastructure mediated by Core | Preserves independent identities and user control without losing governance |
| Default Runtime | `codex exec`; OpenAI Agents SDK; Codex app-server | Codex app-server | Persistent threads, turns, streaming, approvals, interruption, and resume |
| Batch execution | Remove CLI; use app-server for everything | Keep `codex exec` as batch/spike adapter | Useful for bounded jobs and tests, but not product lifecycle |
| UI transport | WebSocket/local HTTP; VS Code `postMessage` | `postMessage` for V1 | Native, local, no listener/auth surface; domain messages remain transport-independent |
| UI contract | Raw provider events; AG-UI; custom typed domain contract | Versioned Agent Canvas Command/Event contract | Canvas-specific Delegation, Approval, Artifact, and projection semantics |
| Tool integration | Direct provider-specific calls; MCP everywhere; Tool Gateway + MCP adapters | Host Tool Gateway with MCP at capability edges | Central policy, schema validation, receipts, and provider portability |
| Internal Agent communication | A2A between local Agents; hidden transcript sharing; Orchestrator Handoff Packet | Orchestrator Handoff Packet | Least-context transfer, provenance, and no false claims |
| Remote Agents | Custom HTTP; ACP; A2A | A2A gateway, Deferred | A2A fits independently hosted, discoverable, asynchronous Agent services |
| Other coding Agents | Custom CLI parsing; A2A; ACP | ACP Runtime adapter, Deferred | ACP fits editor/client-to-coding-agent lifecycle |
| State | Mutable JSON; relational CRUD; append-only events + projections | SQLite Event Store + projections | Replay, recovery, causation, idempotency, and auditability |
| Process boundary | Separate daemon immediately; everything inside Webview; Core library in Extension Host | Framework-independent Core loaded by Extension Host | Minimal deployment while preserving future daemon migration |
| Project capability transport | Local HTTP MCP; public remote MCP; stdio MCP | Supervised stdio Project MCP | No inbound port; narrow project/runtime lifetime |
| Credentials | Prompt/env injection; scrape another extension; brokered supported auth | SecretStorage and Runtime-supported auth | Avoid secret exposure and unsupported credential coupling |

## Why orchestration does not remove direct Agent chat

There are two independent paths:

### Conversation path

```text
User ↔ selected Agent's Session
```

The Core creates the Run, streams the selected Agent's response, and records observable events. It does not substitute a manager Agent or summarize the message unless a product feature explicitly requests a summary.

### Collaboration path

```text
Agent A or User → Delegation Proposal → Orchestrator → Agent B Run
```

The user can open Agent B's Session while it runs, inspect evidence, and speak directly to B. Results return through the durable Delegation aggregate so Agent A and the user can accept or revise them.

The Orchestrator is deterministic application code. A future Coordinator is simply another visible Agent with no hidden authority.

## Why not A2A internally

Local Agents share one Project, Core, policy engine, event store, and process trust boundary. Wrapping each in HTTP, Agent Cards, authentication, and A2A Tasks would add distributed-system cost without creating real independence. A2A becomes appropriate only when the remote party owns its own lifecycle and trust boundary.

## What remains replaceable

- Codex app-server can be replaced by another Runtime Adapter.
- VS Code can be joined by another UI client using the same Application API.
- SQLite can be replaced behind the Event Store port if replay semantics remain intact.
- MCP/ACP/A2A versions can evolve inside adapters.
- The Domain model and event semantics remain the stable center.

