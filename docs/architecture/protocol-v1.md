# Agent Canvas Protocol v1

Status: Proposed wire contract for the architecture baseline  
Transport today: VS Code `postMessage`  
Future transport: local IPC without changing domain messages

## 0. What “protocol over postMessage” means

`postMessage` is the **transport** supplied by VS Code. It moves JavaScript objects between the sandboxed Webview and the trusted Extension Host inside the local VS Code instance. It is not an Internet protocol and is unrelated to MCP or A2A.

The Agent Canvas UI Protocol is the **application contract** carried over that transport: allowed command/event names, payload schemas, identifiers, ordering, errors, and state-transition meaning.

```text
Webview UI
  └─ vscode.postMessage(CommandEnvelope)
       └─ VS Code local Webview bridge
            └─ Extension Host validates and handles the command

Extension Host
  └─ webview.postMessage(EventEnvelope)
       └─ VS Code local Webview bridge
            └─ Webview updates its projection
```

Example:

```ts
// Transport call
vscode.postMessage({
  protocolVersion: 1,
  commandId: 'cmd_123',
  projectId: 'project_1',
  type: 'message.submit',
  actor: { type: 'user', id: 'local-user' },
  issuedAt: '2026-11-30T18:00:00Z',
  payload: { agentId: 'agent_a', content: 'Review this design.' }
});
```

If the transport later changes to a Unix socket, WebSocket, or local daemon IPC, the same validated command can remain unchanged. Webview input is treated as untrusted; the Extension Host validates every envelope before calling the Core.

Implementation status: the live bridge requires `protocolVersion: 1` in both directions and rejects incompatible or malformed UI commands. A separate Core View projector produces stable UI-facing Agents, Runs, Delegations, Questions, and semantic edges. The direct-conversation path now publishes and consumes `core.snapshot`; legacy `ProjectState` remains only for message content, layout, and not-yet-migrated Delegation flows.

## 1. Envelope

```ts
interface CommandEnvelope<TType extends string, TPayload> {
  protocolVersion: 1;
  commandId: string;
  projectId: string;
  expectedProjectRevision?: number;
  type: TType;
  issuedAt: string;
  actor: { type: 'user' | 'agent' | 'system'; id: string };
  payload: TPayload;
}

interface EventEnvelope<TType extends string, TPayload> {
  protocolVersion: 1;
  eventId: string;
  sequence: number;
  projectId: string;
  aggregateId: string;
  aggregateRevision: number;
  correlationId: string;
  causationId?: string;
  type: TType;
  occurredAt: string;
  payload: TPayload;
}
```

Commands request an effect and may be rejected. Events state facts and are immutable. UI acknowledgements are not domain events.

## 2. Command result

```ts
type CommandResult =
  | { commandId: string; status: 'accepted'; resultingEventIds: string[] }
  | { commandId: string; status: 'rejected'; error: ProtocolError };

interface ProtocolError {
  code: 'invalid_payload' | 'not_found' | 'conflict' | 'permission_denied' |
        'capability_unavailable' | 'busy' | 'runtime_unavailable' | 'internal';
  message: string;
  retryable: boolean;
  details?: Record<string, unknown>;
}
```

## 3. Initial command set

- `agent.create`
- `agent.update`
- `session.open`
- `message.submit`
- `run.cancel`
- `delegation.propose`
- `delegation.accept`
- `delegation.requestRevision`
- `approval.resolve`
- `artifact.attach`
- `canvas.nodeMove`

The model cannot directly issue privileged commands. Runtime requests are translated into proposals whose actor remains the originating Agent.

## 4. Initial domain events

- `AgentCreated`, `AgentUpdated`
- `SessionOpened`, `SessionBoundToRuntime`
- `RunScheduled`, `RunStarted`, `RunWaiting`, `RunCompleted`, `RunFailed`, `RunCancellationRequested`, `RunCancelled`
- `MessageSubmitted`, `MessageDeltaObserved`, `MessageCompleted`
- `DelegationProposed`, `DelegationCreated`, `DelegationResultReady`, `DelegationRevisionRequested`, `DelegationAccepted`, `DelegationFailed`
- `ToolInvocationProposed`, `ToolInvocationApproved`, `ToolInvocationDenied`, `ToolInvocationStarted`, `ToolInvocationSucceeded`, `ToolInvocationFailed`
- `ApprovalRequested`, `ApprovalResolved`
- `ArtifactAttached`, `ArtifactProduced`, `ArtifactVerified`

Streaming deltas may be transient for rendering, but completed messages and meaningful activity are persisted. High-frequency events use a separate runtime stream and are compacted into durable domain events.

## 5. Runtime event normalization

Provider events are mapped at the adapter boundary:

| Provider concept | Normalized event |
|---|---|
| Codex `thread/*` | Session lifecycle |
| Codex `turn/*` | Run lifecycle |
| Agent message delta | `message.delta` |
| Shell/file/MCP item | `activity.observed` and Tool lifecycle |
| Approval request | `approval.requested` |
| Structured missing-context question | `delegation.questionAsked` + `run.waitingInput` |
| Runtime accepts a supplied answer | `run.inputAcknowledged` → `run.resumed` |
| Runtime error | `run.failed` with structured cause |

Unknown provider events are logged with adapter version but cannot mutate domain state until explicitly mapped.

Answer persistence and execution resumption are deliberately separate. `delegation.questionAnswered` records that the user or source Agent supplied an answer, but the Run remains `waiting_input` until the Runtime adapter acknowledges delivery. Delivery failure produces `run.interrupted`; it must never be rendered as running.

## 6. State machines

### Run

```text
scheduled → starting → running ↔ waiting_for_approval
                         ↔ waiting_input (answer persisted → Runtime acknowledgement → running)
                         ├→ cancellation_requested → cancelled
                         ├→ succeeded
                         ├→ failed
                         └→ interrupted
```

### Delegation

```text
proposed → rejected
        └→ queued → running → result_ready → accepted
                           ├→ revision_requested → running
                           ├→ failed
                           └→ cancelled
```

`Run.succeeded` means the runtime produced a valid result. It does not mean the Delegation was accepted.

### Tool invocation

```text
proposed → denied
        ├→ approved → running → succeeded
        │                    ├→ failed
        │                    └→ cancelled
        └→ running → succeeded   # policy pre-approved
```

## 7. Ordering, replay, and idempotency

- `commandId` is globally unique within a Project and deduplicated.
- Events have a project-wide `sequence` and aggregate-local revision.
- Projection consumers process events at least once and must be idempotent by `eventId`.
- Commands with stale `expectedProjectRevision` fail with `conflict`.
- Tool invocation and external-write commands require an idempotency key.
- Snapshots are caches; replayed events remain authoritative.

## 8. Compatibility

- Breaking envelope or semantic changes increment `protocolVersion`.
- Payload additions are optional within the same version.
- Runtime adapter wire formats are not exposed to UI clients.
- MCP, ACP, A2A, and AG-UI objects are translated at adapters and never become the internal domain model.

