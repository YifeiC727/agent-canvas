# Agent Canvas Architecture Baseline v1

Status: Accepted baseline  
Date: 2026-11-30  
Scope: architecture and contracts, not current implementation completeness

## 1. Product boundary

Agent Canvas is a project-level control plane for multiple long-lived agent identities. It owns orchestration, project context, permissions, audit history, and the VS Code experience. It does not implement a model loop and does not treat model text as authoritative evidence that an action occurred.

The current 0.7 prototype validates interaction concepts only. Its JSON store, direct `codex exec` integration, and Extension Host state machine are not the target architecture.

## 2. Architectural principles

1. **Host-owned truth.** Only host-observed commands, runtime events, tool results, approvals, and persisted domain events change project truth.
2. **Central orchestration.** Agents propose work; the Orchestrator authorizes, schedules, routes, and records it.
3. **Logical agents, replaceable runtimes.** An Agent is a durable project identity, not a process or model session.
4. **Capabilities, not ambient access.** Agents receive explicit tools, roots, artifacts, and network capabilities for each Run.
5. **Observable work, private reasoning.** UI exposes status, inputs, tool activity, evidence, results, and decisions, not hidden chain-of-thought.
6. **Event-derived UI.** Canvas and chat are projections of persisted facts, never the source of business state.
7. **Local-first, interoperability at the edge.** The core works offline with local storage. MCP, ACP, and A2A are adapters at defined boundaries.

## 3. System topology

Rendered diagram: [open the SVG](agent-canvas-v1.svg).

![Agent Canvas architecture](agent-canvas-v1.svg)

```mermaid
flowchart LR
  subgraph VSCode[VS Code Extension]
    UI[Canvas / Conversation / Activity]
    BRIDGE[UI Protocol Bridge]
  end

  subgraph Core[Agent Canvas Core]
    API[Command + Query API]
    ORCH[Orchestrator]
    SCHED[Scheduler]
    CTX[Context Compiler]
    POLICY[Permission Broker]
    TOOLS[Tool Gateway]
    PROJ[Projection Engine]
  end

  subgraph Persistence[Project Storage]
    EVENTS[(SQLite Event Store)]
    READ[(Read Models)]
    MANIFEST[project.yaml]
    ARTIFACTS[Artifacts / Decisions]
  end

  subgraph Runtimes[Runtime Adapters]
    CODEX[Codex app-server]
    SDK[OpenAI Agents SDK]
    ACP[ACP Adapter - future]
    A2A[A2A Gateway - future]
  end

  subgraph Capability[Capability Providers]
    PROJECT[Project MCP Server]
    MCP[External MCP Servers]
    WORKSPACE[Workspace / Git]
    CONNECTORS[External Services]
  end

  UI <-->|versioned commands + events| BRIDGE
  BRIDGE <--> API
  API --> ORCH
  ORCH <--> SCHED
  ORCH --> CTX
  ORCH --> POLICY
  ORCH --> TOOLS
  ORCH --> EVENTS
  EVENTS --> PROJ
  PROJ --> READ
  API --> READ
  SCHED <--> Runtimes
  Runtimes <--> TOOLS
  TOOLS <--> PROJECT
  TOOLS <--> MCP
  PROJECT <--> MANIFEST
  PROJECT <--> ARTIFACTS
  PROJECT <--> WORKSPACE
  MCP <--> CONNECTORS
```

## 4. Ownership model

| Object | Owner | Meaning |
|---|---|---|
| `Project` | Agent Canvas Core | Permission, storage, and collaboration boundary |
| `AgentDefinition` | Project | Durable name, role, instructions, capability policy, runtime binding |
| `RuntimeBinding` | Core configuration | Adapter type and non-secret configuration |
| `Session` | Runtime, referenced by Core | Persistent runtime conversation/thread |
| `Run` | Orchestrator | One execution attempt against a Session |
| `Delegation` | Orchestrator | Durable work contract from a source Agent to a target Agent |
| `ToolInvocation` | Tool Gateway | One proposed/approved/executed capability call |
| `Approval` | Permission Broker | User or policy decision for a concrete proposed effect |
| `Artifact` | Project | Addressable input/output with provenance |
| `DomainEvent` | Event Store | Immutable fact used to rebuild projections |

An Agent may own several Sessions over time. A Delegation may contain multiple Runs due to retries or revisions. A Run may contain multiple Tool Invocations and Approval pauses.

## 5. Core execution flow

### 5.1 Direct conversation

Direct conversation remains a first-class capability. “Central Orchestrator” does **not** mean the user must talk to an Orchestrator persona which paraphrases every message. The user selects Agent A and sees Agent A's own Session. Infrastructure is mediated; conversational identity is direct.

```text
User → Agent A conversation pane → Command API → Agent A Runtime Session
User ← Agent A conversation pane ← normalized message events ← Agent A Runtime Session
```

The Orchestrator validates and records the Run, but does not rewrite Agent A's response. The user may switch to Agent B and converse with B directly at any time. A “Project Coordinator” may later exist as an ordinary Agent, but the deterministic Orchestrator itself is not an LLM or chat persona.

1. UI sends `message.submit` with Agent and client command IDs.
2. Orchestrator validates the Agent, project revision, and concurrency policy.
3. Context Compiler creates a bounded Context Package.
4. Scheduler starts a Run through the selected Runtime Adapter.
5. Normalized Runtime Events are appended to the Event Store.
6. Projection Engine updates conversation, status, evidence, and activity views.

### 5.2 Delegation

1. User or Agent submits a `DelegationProposal`.
2. Orchestrator validates target capability, budget, permissions, and concurrency.
3. Accepted proposal becomes an immutable `DelegationCreated` event.
4. Context Compiler creates a Handoff Packet; raw source transcript is not copied by default.
5. Scheduler creates a target Run.
6. Runtime and tool events remain linked through `correlationId`, `delegationId`, and `runId`.
7. A non-empty result produces `DelegationResultReady`, not `Completed`.
8. Source/user accepts, requests revision, or rejects the result.

An Agent cannot make a delegation true by writing “I contacted Agent B.” Runtime text may propose a delegation, but only an Orchestrator event creates it.

## 6. Context Compiler

The compiler is deterministic and testable. Inputs are references, not an unbounded transcript dump.

```ts
interface ContextPackage {
  projectGoal: string;
  agentInstructions: string;
  acceptedDecisions: DecisionRef[];
  artifacts: ArtifactRef[];
  handoff?: HandoffPacket;
  recentSessionMessages: MessageRef[];
  openQuestions: string[];
  capabilityManifest: CapabilityGrant[];
  budget: ContextBudget;
}
```

Compilation order:

1. project constitution and active goal;
2. target Agent instructions;
3. accepted decisions;
4. explicitly attached artifacts;
5. Handoff Packet;
6. bounded target-session history;
7. capability and permission constraints.

Source Agent private history is excluded unless explicitly attached or summarized into the Handoff Packet.

## 7. Runtime boundary

The Core consumes a normalized event stream and never parses provider events in UI code.

```ts
interface RuntimeAdapter {
  id: string;
  capabilities(): Promise<RuntimeCapabilities>;
  createSession(input: CreateSessionInput): Promise<RuntimeSessionRef>;
  resumeSession(ref: RuntimeSessionRef): Promise<void>;
  startRun(input: StartRunInput): AsyncIterable<RuntimeEvent>;
  resolveApproval(input: ResolveRuntimeApproval): Promise<void>;
  cancel(runRef: RuntimeRunRef): Promise<void>;
  close(): Promise<void>;
}
```

Required normalized events:

- `run.started`
- `message.delta`
- `activity.observed`
- `tool.proposed`
- `tool.started`
- `tool.completed`
- `approval.requested`
- `run.waiting`
- `run.completed`
- `run.failed`
- `run.cancelled`

The default target adapter is Codex app-server. `codex exec --json` remains a batch/spike adapter only. OpenAI Agents SDK may remain an alternate runtime, but must pass the same contract tests.

## 8. Persistence

```text
.agent-canvas/
  project.yaml             # reviewable project and Agent definitions
  decisions.md             # accepted human-readable decisions
  artifacts/               # versionable project outputs
  state.sqlite             # local event log and projections; ignored by Git
```

SQLite tables are implementation details, but the logical aggregates are:

- projects and agents;
- runtime bindings and sessions;
- runs and run attempts;
- delegations and revisions;
- tool invocations and approvals;
- messages and artifacts;
- append-only domain events;
- canvas layout projection.

Every mutation is transactionally appended as an event before a new projection is exposed. Events carry schema version, aggregate revision, correlation ID, and causation ID.

## 9. Concurrency and scheduling

- Default: one active Run per Agent Session.
- Project concurrency is configurable; initial default is three read-only Runs.
- A write-capable Run obtains a workspace write lease.
- Parallel writes to the same workspace are prohibited until worktree isolation exists.
- Cancellation is idempotent and has `requested → acknowledged → terminal` states.
- Restart recovery marks unresumable local Runs `interrupted`; resumable Runtime Sessions retain their external reference.
- Scheduler, not UI or Runtime text, owns retries and backoff.

## 10. Trust and observability

Evidence levels:

1. **Claim:** model-generated text; never sufficient proof.
2. **Observed activity:** host received a runtime/tool event.
3. **Verified result:** tool output, file hash/diff, test result, or external receipt.
4. **Accepted result:** source/user accepted it against explicit criteria.

The UI may show concise runtime-authored summaries, but never hidden chain-of-thought. Reasoning events, if emitted, are treated as private diagnostic data and are not persisted in the normal project log.

## 11. Dependency rule

Dependencies point inward:

```text
VS Code UI → Application API → Domain Core
Runtime / MCP / SQLite / VS Code APIs → Domain ports
Domain Core → no VS Code, provider SDK, filesystem, or network dependency
```

This enables headless orchestration tests before UI integration.

### V1 process placement

The Domain Core is a framework-independent library loaded in the VS Code Extension Host. Codex app-server is a supervised child process over stdio. Project MCP uses stdio and has no inbound network listener. This is a deployment choice, not a domain dependency; a future daemon must implement the same ports and protocol.

## 12. Implementation gates

Feature implementation resumes only after:

1. domain schemas and state transitions are versioned;
2. Runtime Adapter contract tests exist;
3. Tool/Approval lifecycle is testable without VS Code;
4. an in-memory Event Store can replay projections;
5. the Codex app-server adapter passes start, stream, cancel, approval, resume, and failure tests;
6. the UI consumes commands/events rather than mutating business state directly.

