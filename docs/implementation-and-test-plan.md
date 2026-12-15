# Agent Canvas Implementation and Test Plan

Status: Active  
Architecture source of truth: `docs/architecture/architecture-v1.md` and accepted ADRs  
Product/UI source of truth: `docs/design/product-and-ui-spec.md`  
Canvas object model: `docs/product/task-artifact-and-graph-model.md`  
Use-case logic: `docs/product/use-case-catalog.md`  
Execution order: `docs/development-roadmap.md`  
Primary objective: make multi-Agent work truthful, directly understandable, independently conversational, safely orchestrated, and recoverable across projects and restarts.

## 1. Product invariant

Every implementation decision must improve at least one of these user outcomes:

1. converse directly with a chosen Agent without losing its independent context;
2. delegate work without manually copying context;
3. understand within ten seconds who is doing what and why;
4. verify actions, evidence, permissions, and results;
5. resume the Project after restart without re-explaining accepted context;
6. prevent private Agent-session information from leaking to another Agent.

If a feature does not advance one of these outcomes or enable a required architectural dependency, it does not enter the main roadmap.

## 2. Feature gate

Before implementation, every feature proposal must answer:

| Question | Required answer |
|---|---|
| User problem | A concrete problem observed in a reference workflow |
| Domain owner | Which aggregate/service owns truth |
| State transition | Commands, events, and terminal states |
| Information boundary | Who may read/write the data |
| Evidence | What proves the action happened |
| Failure/recovery | Cancellation, retry, restart, and unknown-outcome behavior |
| Test oracle | Deterministic evidence that the behavior is correct |
| UI necessity | Why this needs visible UI rather than an existing flow |

Reject or defer when any required answer is missing.

### UI design gate

Every visible control must also declare its semantic owner, navigation level, responsive behavior, keyboard behavior, and complete state set. A low-frequency action does not automatically belong in an overflow menu. The Project menu may contain only Project-owned actions; contextual Agent/Run actions remain with the selected object; templates remain in onboarding or a template gallery.

The default Canvas must not contain scenario-specific presets or domain-empty nodes. In particular, `CV starter team`, `Add optional task`, and `Add optional artifact` are legacy prototype controls to remove, not product requirements.

### Artifact example

“Add an Artifact card” fails the gate: it creates visual inventory without content, provenance, consumers, or a lifecycle.

An Artifact feature becomes valid only when it provides:

- immutable identity and content/reference type;
- producer Agent/Run and source provenance;
- visibility and sensitivity scope;
- hash/version and verification state;
- attachment to Context Package or Delegation;
- at least one reference scenario that consumes it;
- recovery and migration behavior.

Until then, the prototype Artifact creation control is not developed further and should be removed or hidden when the new UI shell replaces the prototype.

## 3. Delivery strategy

Build the new architecture beside the 0.7 prototype. Do not incrementally move domain rules around inside `src/extension.ts`.

```text
packages/domain       pure schemas, invariants, events, projections
packages/application  command handlers and orchestration use cases
packages/testing      deterministic clocks, IDs, fake runtimes and fixtures
packages/adapters     runtime, storage, MCP and VS Code adapters
apps/vscode           final composition root and Webview shell
```

Dependency rule:

```text
apps/adapters → application → domain
domain → no framework, filesystem, network, VS Code, or provider dependency
```

## 4. Test layers

### 4.1 Schema tests

Test command/event parsing, optional/required fields, version rejection, identifier shape, and payload limits.

Why: Webview, runtime, MCP, and persisted records are separate trust boundaries. TypeScript types disappear at runtime.

Failure means: untrusted or old data can enter Core with undefined semantics.

### 4.2 Domain invariant tests

Test legal and illegal state transitions for Session, Run, Delegation, Approval, Message visibility, and Artifact provenance.

Why: races and retries are inevitable; correctness must not depend on UI button order.

Failure means: the project can claim work or access that did not occur.

### 4.3 Projection/replay tests

Apply the same events from an empty state and compare the complete projection. Test duplicate event delivery and snapshots.

Why: restart recovery and auditability depend on deterministic replay.

Failure means: persisted history cannot reproduce what the UI shows.

### 4.4 Application use-case tests

Run direct conversation, scoped sharing, delegation, question/answer, revision, acceptance, cancellation, and concurrency using an in-memory Event Store and fake Runtime.

Why: proves product flows without VS Code or provider nondeterminism.

Failure means: architecture contracts are incomplete; adapters must not be built around them yet.

### 4.5 Runtime Adapter contract tests

Every adapter must pass the same suite for session creation/resume, streaming, tool activity, approval pause/resume, cancellation, malformed events, disconnect, and terminal status.

Why: Orchestrator behavior must not change when Runtime changes.

Failure means: adapter cannot be offered as a compatible Runtime.

### 4.6 Tool and security tests

Test schema validation, capability denial, path/root escape, secret redaction, approval scope, external-write idempotency, timeout, and unknown outcome.

Why: models and remote tool descriptions are untrusted; side effects must be host-enforced.

Failure means: release blocker for any write-capable build.

### 4.7 Persistence integration tests

Use a temporary SQLite database to test atomic append, optimistic conflict, migration, corruption handling, projection checkpoints, and process restart.

Why: an in-memory passing test does not prove durable ordering and recovery.

Failure means: local Project history is not trustworthy.

### 4.8 Protocol bridge tests

Feed malformed, stale, duplicate, unauthorized, and valid Webview envelopes through the Extension Host bridge.

Why: `postMessage` callers are untrusted and transport delivery may repeat.

Failure means: UI can bypass Core invariants or create duplicate work.

### 4.9 VS Code/Electron end-to-end tests

Automate open Canvas, create/select Agent, direct message, streamed status, Stop, delegation, approval, reload, and responsive layout.

Why: headless tests cannot prove VS Code lifecycle, Webview focus, extension restart, or real rendering.

Failure means: build is not installable even when Core is correct.

Required layout matrix: 375, 768, 1024, and 1440 px. Assert no horizontal overflow; selected-Agent settings can be closed without losing conversation state; active Send becomes Stop; Project menu contains no mixed-owner or scenario-specific entries.

### 4.10 Reference-scenario acceptance tests

Run two end-to-end fixtures:

- internship/CV: Job Scout → Fit Analyst → CV Tailor → Reviewer;
- software project: Researcher → Implementer → Reviewer.

Why: prevents a technically elegant protocol from becoming a generic demo with no useful workflow.

Failure means: product milestone is not complete.

## 5. Phase plan and gates

### Phase 1A — Domain foundation

Implement:

- versioned command/event envelopes;
- Agent, Session, Message, Run, Delegation;
- Information Scope and explicit sharing;
- deterministic project projection;
- in-memory Event Store with command idempotency and optimistic revision;
- deterministic clock and ID test ports.

Required tests:

- private message to Agent A cannot be read by Agent B;
- explicit project/Agent/delegation share grants only the requested access;
- raw Agent text cannot create a Delegation;
- duplicate command ID produces no duplicate event;
- stale expected revision is rejected;
- event replay produces identical state;
- illegal Run/Delegation transitions are rejected.

Exit: direct-message and A → B → result → revision → accept flows pass headlessly.

### Phase 1B — Application orchestration

Implement Scheduler ports, Context Compiler, concurrency policy, cancellation lifecycle, and Fake Runtime.

Required tests:

- one active Run per Session;
- configured project concurrency enforced;
- cancellation idempotent;
- target context contains only authorized references;
- retry creates a new Run attempt without rewriting history;
- source receives result/failure through Delegation events.

Exit: no VS Code/provider code is required to prove orchestration.

### Phase 2 onward

Follow `docs/architecture/development-sequence.md`. A phase begins only when the previous exit criterion has durable automated evidence.

## 6. Definition of done

A change is done only when:

1. user outcome and non-goals are stated;
2. schema and invariants are reviewed;
3. focused tests fail before implementation or cover a reproduced defect;
4. implementation passes focused and full checks;
5. failure, cancellation, and restart behavior are covered proportionally to risk;
6. observability identifies Agent, Session, Run, correlation, and evidence;
7. documentation and migrations are updated;
8. no unsupported claim of runtime/tool/collaboration success remains;
9. UI is visually verified when UI changed;
10. known limitations are recorded, not hidden by a green build.
11. the change passes the UI Design Gate when it adds or moves a visible control.

## 7. Continuous decision discipline

At the start of each iteration:

1. inspect current evidence and reference workflows;
2. choose the highest-impact unmet invariant;
3. apply the Feature Gate;
4. write the test oracle;
5. implement the smallest complete domain behavior;
6. verify and record the next architectural risk.

Do not use “the user can review later” as a stopping condition when safe, authorized implementation and verification remain.

