# Agent Canvas PRD

> Architecture note (2026-11-30): the architecture baseline and accepted decisions now live in [architecture/architecture-v1.md](architecture/architecture-v1.md) and [adr/README.md](adr/README.md). Where this earlier PRD conflicts with those documents, the architecture baseline and ADRs take precedence.

> Status: Architecture-reconciled draft v0.2  
> Updated: 2026-12-01  
> Product form: Local-first VS Code Extension + Local Orchestrator  
> Working name: Agent Canvas

## 1. Product Summary

Agent Canvas is a workspace where a person and multiple Agents collaborate on long-running Projects. In VS Code, users create, organize and talk directly to multiple Agents on a spatial canvas. The Agents work on the same project. They share tasks, Artifacts, Decisions and project memory under permission control. They do not blindly share every chat log.

Phase one does not try to replace Codex, Claude Code or Copilot. It aims to be a shared project and interaction layer on top of them.

## 2. Problem

Today's AI workflows break down in four main places:

1. Conversations are isolated in separate windows or sessions. Passing information between them depends on manual summaries.
2. Sub-Agent calls are opaque. Users usually cannot step into a sub-Agent's conversation.
3. Parallel tasks lack a single spatial view of status, dependencies and points for human intervention.
4. Project knowledge is scattered across chat logs. It is hard to trace, reuse, audit and version.

## 3. Product Goals

### 3.1 MVP Goals

In one VS Code workspace, users can:

- create multiple named Agents;
- view and operate on Agents, real Delegations and, on demand, Artifact lineage on the canvas;
- talk directly to each Agent;
- delegate work to an Agent with a goal, acceptance criteria and explicit context;
- have multiple Agents work in parallel;
- explicitly hand off one Agent's output to another Agent;
- get stable project facts and decisions from shared Project Memory;
- see run status, outputs and errors;
- approve file writes or high-risk tool calls before they happen.

### 3.2 Non-goals

The MVP does not include:

- a fully autonomous "AI company";
- arbitrarily complex BPMN/no-code automation;
- real-time multi-user collaboration;
- cloud-hosted Agents;
- a custom code editor;
- syncing every Agent's full chat history by default;
- support for every model vendor and every CLI at once.

## 4. Target Users and First Scenario

### 4.1 Target Users

- individual knowledge workers who handle research, documents and code;
- developers who want to delegate in parallel but keep control;
- students, job seekers and researchers who use VS Code to manage non-code Projects.

### 4.2 First Validation Scenario: Internship Analysis and CV Management

Default team:

- Job Scout: extracts and organizes job postings;
- Fit Analyst: analyzes fit against the user's background;
- CV Tailor: suggests CV changes for each job;
- Reviewer: checks for exaggeration, missing evidence and wording problems.

Reference input resources (imported or attached by the user; no empty Artifact nodes are created automatically):

- `profile.md`
- `master-cv.md`
- `jobs.csv`
- `evidence-bank.md`
- `application-status.csv`

This scenario covers web research, structured data, document editing, review, human approval and multi-Agent handoff. It tests whether the product is general-purpose better than a code-only demo.

## 5. Core Concepts

| Concept | Definition |
|---|---|
| Project | Maps to one VS Code workspace. It is the boundary for permissions, memory and Artifacts |
| Agent | An executor with a name, role, instructions, Runtime, tool permissions and a private session |
| Work Item | Deferred: added only when unassigned backlog, splitting, dependencies or scheduling are needed. It must not duplicate Delegation |
| Artifact | A versioned file, web snapshot, structured result, diff or report with a known source. It is imported, produced, or promoted from a Run result |
| Delegation | A persistent collaboration contract from the user or a source Agent to a target Agent. It contains a goal, acceptance criteria and explicit context |
| Decision | A long-term project conclusion confirmed by the user or an authorized Agent |
| Project Memory | Shared memory made of project facts, Decisions and the Artifact index |
| Checkpoint | A state where an Agent pauses and waits for human input or approval |
| Run | One traceable execution attempt by an Agent within a Session |

## 6. User Experience

### 6.1 VS Code Entry Points

- Activity Bar: Agent Canvas icon;
- Side Bar: lists of Projects, Agents, Delegations and Runs;
- Editor Tab: the main canvas, with zoom and drag;
- Panel: run logs, approval queue, diffs and terminal output;
- Command Palette: create Agent, start a delegation, open canvas, pause all runs.

### 6.2 Canvas Nodes

- Agent Node: avatar, role, status, current Run/Delegation, unread messages;
- Delegation Edge/Inspector: requester, executor, goal, acceptance criteria, shared references, status and result;
- Artifact Node/Inspector: shown only when a real resource exists and the current view needs it. Shows file/URL/result type, version, source and consumers;
- Decision Node: conclusion, status, rationale, confirmed by;
- Checkpoint Node: action awaiting approval and its risk description.

### 6.3 Semantic Relationship Graph

- policy topology: executable policies for allowed delegations, default review/escalation paths and context categories;
- active collaboration: current collaboration produced by real Delegation/Run events;
- information lineage: source relationships for the Artifacts and results that Runs use, produce and pass on.

Every edge must map to a domain event or a persisted policy that the Orchestrator can enforce. Edges cannot be visual decoration only. Moving nodes next to each other only affects layout. It does not change permissions, context or Agent communication.

### 6.4 Core Flow

```mermaid
flowchart LR
    U[User] -->|create / talk directly| A[Agent]
    U -->|create collaboration contract| G[Delegation]
    G -->|executor| A
    A -->|read authorized context| M[Project Memory]
    A -->|execution attempt| R[Run]
    R -->|produces| F[Artifact / Diff]
    R -->|high-risk action| C[Checkpoint]
    C -->|approve / reject / modify| U
    F -->|handoff packet| B[Another Agent]
    U -->|confirm| D[Decision Log]
    D --> M
```

## 7. Memory and Context Design

### 7.1 Four Memory Layers

1. Project Constitution: goals, constraints, terminology and preferences;
2. Artifact Memory: project files and external material;
3. Decision Log: confirmed long-term decisions;
4. Agent Session: each Agent's private conversation history.

### 7.2 Context Compiler

Before each execution, the Context Compiler builds a minimal context package:

```text
Run/delegation brief
+ relevant project rules
+ explicitly attached artifacts
+ relevant accepted decisions
+ upstream handoff packet
+ bounded recent agent history
```

By default it does not include other Agents' full transcripts. Information moves between Agents through Artifacts, Decisions or Handoff Packets.

### 7.3 Handoff Packet

```ts
interface HandoffPacket {
  sourceAgentId: string;
  targetAgentId: string;
  delegationId: string;
  summary: string;
  claims: Array<{ text: string; evidenceRefs: string[] }>;
  artifactRefs: string[];
  openQuestions: string[];
  requestedAction: string;
}
```

## 8. Release Plan

### V0 — Interaction Spike (about 3–5 days)

Goal: prove that direct multi-Agent chat and canvas interaction work inside a VS Code Webview.

- VS Code extension skeleton;
- Webview canvas;
- create/move/delete Agent Nodes;
- a separate chat panel for each Agent;
- one Runtime Adapter;
- local JSON/SQLite persistence;
- mock run status.

Exit criteria: the canvas and chats are restored after restarting VS Code. Two Agent chats can be open at once.

### V0.1 — Usable Local MVP

- projections of Agents and real Delegations/Runs;
- real streaming model responses;
- multiple Runs in parallel;
- explicit handoff;
- Project Constitution and Decision Log;
- file read permissions;
- approval before file writes;
- Run timeline, errors and cancellation;
- a job search/CV acceptance fixture, not a permanent button in the UI.

Exit criteria: the user can complete the full "job analysis → fit → CV suggestions → review" flow without copying conversations by hand.

### V0.2 — Developer Project Support (about 3–5 weeks)

- diff viewer with apply/reject;
- terminal/tool approval;
- Git branch/worktree isolation;
- Agent review/critic mode;
- workspace file watcher;
- MCP tool adapter;
- token/cost and run limits.

Exit criteria: two Agents can modify the same codebase in parallel in isolated worktrees. The user reviews and merges the results.

### V0.3 — Runtime Interoperability

- a second Runtime Adapter;
- CLI or SDK session adapters for Codex, Claude, Copilot and others;
- Runtime capability negotiation;
- Agent templates and Project templates;
- importable/exportable canvas manifest.

### V1 — Project Operating System

- configurable automatic routing and conditional edges;
- reusable workflows/subgraphs;
- long-running tasks and notifications;
- evaluation, replay and run comparison;
- multi-user collaboration and permissions;
- optional remote executors.

## 9. Technical Architecture

```mermaid
flowchart TB
    subgraph VSCode[VS Code Extension Host]
      CMD[Commands & Views]
      API[VS Code API Adapter]
      WEB[Webview UI: Canvas + Chat + Timeline]
    end

    subgraph Core[Local Orchestrator]
      BUS[Typed Event Bus]
      REG[Agent / Delegation Registry]
      SCHED[Run Scheduler]
      CTX[Context Compiler]
      PERM[Permission Broker]
      ART[Artifact Service]
    end

    subgraph Runtime[Runtime Adapters]
      CODEX[Codex app-server Adapter]
      CLI[Legacy codex exec Adapter]
      MCP[MCP Adapter]
    end

    subgraph Storage[Project-local Storage]
      DB[(SQLite Event Store)]
      MAN[.agent-canvas/project.yaml]
      MEM[Markdown Decisions / Memory]
      FS[Workspace Files]
      GIT[Git / Worktrees]
    end

    WEB <-->|postMessage typed protocol| CMD
    CMD <--> API
    CMD <--> BUS
    BUS <--> REG
    BUS <--> SCHED
    SCHED --> CTX
    SCHED --> PERM
    SCHED <--> CODEX
    SCHED <--> CLI
    SCHED <--> MCP
    CTX <--> ART
    REG <--> DB
    BUS <--> DB
    ART <--> MAN
    ART <--> MEM
    ART <--> FS
    API <--> GIT
```

### 9.1 Process Boundaries

For the MVP, we recommend running the Orchestrator inside the VS Code Extension Host. This cuts inter-process communication and deployment cost. Once Runtimes need isolation or run for a long time, split it out into a local daemon.

### 9.2 Webview and Extension Host Communication

The Webview never accesses the file system or model keys directly. It only sends strongly typed commands:

```ts
type UiCommand =
  | { type: 'agent.create'; payload: CreateAgentInput }
  | { type: 'chat.send'; payload: SendMessageInput }
  | { type: 'delegation.create'; payload: CreateDelegationInput }
  | { type: 'run.cancel'; payload: { runId: string } }
  | { type: 'approval.resolve'; payload: ApprovalResolution };

type DomainEvent =
  | { type: 'agent.created'; payload: Agent }
  | { type: 'message.delta'; payload: MessageDelta }
  | { type: 'run.statusChanged'; payload: RunStatus }
  | { type: 'artifact.created'; payload: Artifact }
  | { type: 'approval.requested'; payload: ApprovalRequest };
```

The Extension Host validates commands, performs side effects and returns events. This makes the system replayable and testable. It also allows a later move to a standalone daemon.

### 9.3 VS Code API Usage

| Capability | VS Code API |
|---|---|
| Main canvas | `WebviewPanel` / `WebviewViewProvider` |
| Agent/Delegation lists | `TreeDataProvider` |
| Commands | `commands.registerCommand` |
| Project files | `workspace.fs`, `workspace.findFiles` |
| File changes | `FileSystemWatcher` |
| Change preview | `workspace.openTextDocument`, `vscode.diff` |
| Terminal | `window.createTerminal` or `Pseudoterminal` |
| Secret | `ExtensionContext.secrets` |
| State | `workspaceState` + Project SQLite |
| Git | Built-in Git extension API or CLI adapter |

### 9.4 Runtime Adapter

```ts
interface AgentRuntimeAdapter {
  readonly id: string;
  capabilities(): Promise<RuntimeCapabilities>;
  createSession(input: CreateSessionInput): Promise<RuntimeSession>;
  send(input: RuntimeMessageInput): AsyncIterable<RuntimeEvent>;
  cancel(runId: string): Promise<void>;
  resume?(checkpoint: RuntimeCheckpoint): AsyncIterable<RuntimeEvent>;
}
```

The UI does not depend on any one model vendor. Runtime Events are normalized before they enter the Event Store.

## 10. Data Model

Core tables/aggregates:

- `projects`
- `agents`
- `artifacts`
- `decisions`
- `sessions`
- `messages`
- `runs`
- `events`
- `handoffs`
- `approval_requests`
- `canvas_nodes`
- `canvas_edges`

SQLite is the runtime source of truth. The readable `project.yaml`, Decision Markdown and Artifact files are versionable exports. UI state must never become the source of truth for business data.

## 11. Security and Permissions

- The Project is the default permission boundary;
- Agents can only read explicitly authorized directories;
- the Webview never gets API keys;
- shell, network, file write and delete operations are authorized separately;
- every tool call records its input, output, Agent, Run and time;
- irreversible actions such as delete, overwrite and sending data externally require approval by default;
- content from web pages and files is treated as untrusted data and can never be promoted to system instructions;
- Handoffs can filter out sensitive Artifacts and transcripts.

## 12. MVP Acceptance Criteria

### Functionality

- Create at least 4 Agents, each with its own session;
- run at least 3 read-only tasks at the same time;
- the user can enter any Agent's conversation and keep talking;
- after a handoff, the target Agent can cite the source Artifacts and open questions;
- after restarting VS Code, the Project, canvas, messages and Run history are restored;
- an approval prompt is shown before an Agent writes workspace files;
- the user can cancel a run, and the UI ends in a consistent state.

### Quality

- UI commands and domain events have schema validation;
- the Event Store can replay the current Run state;
- Runtime Adapters have contract tests;
- tests for unapproved writes must fail;
- a typical project can be exported in one step, with no dependence on hidden global state.

## 13. Success Metrics

The first round of testing focuses on behavior metrics, not user counts:

- zero manual copy-pastes of context when completing a cross-Agent project;
- the user can answer "what is each Agent doing" within 10 seconds;
- every final conclusion can be traced to an Agent, Run and Artifact;
- at least 80% of cross-Agent information moves through Handoffs/Artifacts/Decisions;
- after reopening a project, the user does not need to re-explain core goals or past decisions.

## 14. Key Risks

| Risk | Mitigation |
|---|---|
| The canvas turns into a complex workflow editor | Show only Agents and active Delegations by default. Policy/lineage/history expand through filters |
| Shared memory pollution | Decisions need confirmation. Context is compiled on demand |
| Multi-Agent costs get out of control | Concurrency limits, budgets, cancellation, usage display |
| CLI sessions are hard to adapt reliably | V0 uses one official SDK first. CLIs move to V0.3 |
| Webview and state drift out of sync | Event sourcing + typed protocol |
| Conflicts from parallel file writes | V0.1 uses a single approval flow. V0.2 adds worktrees |
| Non-code scenarios get sidelined | The first template is job search/CV, not a code demo |

## 15. Frozen Direction and Use Case Catalog

Runtime, protocol, storage, permissions and process boundaries are frozen by `docs/architecture/` and the ADRs. `docs/product/use-case-catalog.md` is the authority on product behavior. See `docs/development-roadmap.md` for the current execution order.
