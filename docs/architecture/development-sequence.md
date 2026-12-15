# Development Sequence

The current 0.7 implementation is an interaction prototype. Do not incrementally refactor its large Extension Host state machine into the target architecture. Build the new Core beside it, prove contracts headlessly, then replace slices through adapters.

This document describes architectural dependencies. Product delivery is regrouped into vertical milestones in `docs/development-roadmap.md`; use-case completion, not component presence, is the release measure.

## Phase 0 — Architecture freeze

Status: complete

Deliverables:

- accepted architecture and ADRs;
- protocol placement and ownership model;
- direct conversation vs delegation semantics;
- tool, permission, and external-interaction policy;
- implementation gates.

## Phase 1 — Domain Core

Status: in progress

Implemented evidence as of 2026-12-01:

- framework-independent `packages/domain`, `packages/application`, and `packages/testing` foundations;
- runtime-validated command schemas;
- Agent, Session, Message, Run, and Delegation projections;
- explicit session/project/selected-Agent/delegation information scopes;
- Context Compiler with active-delegation isolation;
- in-memory Event Store with command idempotency and optimistic revision;
- deterministic replay with duplicate-event suppression;
- headless A → B → result → revision → accept flow;
- Scheduler enforced at the Orchestrator Run-start boundary: one active Run per Session and configurable Project concurrency;
- provider-neutral Runtime port, deterministic Fake Runtime, and RunCoordinator orchestration loop;
- explicit succeeded, failed, cancellation-requested/acknowledged, cancelled, and interrupted Run semantics;
- Agent-originated DelegationProposal with explicit user approve/reject; Agents cannot directly create collaboration truth;
- deterministic Handoff Packet with explicit references, goal, acceptance criteria, and scoped question/answer history;
- Delegation question lifecycle with structured Runtime questions, `running → waiting_input → running`, authorization, and concurrency semantics;
- answer delivery split into durable answer and Runtime acknowledgement, with visible interruption on delivery failure;
- thirty-one passing Domain/application tests plus the existing Runtime smoke tests.

Still required before Phase 1 exit:

- restart/resume capability negotiation beyond deterministic interruption;
- Codex app-server implementation of the proven Runtime pause/resume contract;
- policy-based proposal auto-approval rules;
- Approval, ToolInvocation, and Artifact schemas are moved to the resource/tool milestone after reliable Run and Delegation flows;
- stronger event payload typing without projection casts;
- full illegal-transition matrix and property/fuzz coverage.

Build framework-independent TypeScript packages:

```text
packages/domain
packages/application
packages/testing
```

Deliverables:

- Agent, Session, Run, Delegation, ToolInvocation, Approval, and Artifact schemas;
- state-transition reducers;
- versioned commands and domain events;
- in-memory Event Store;
- deterministic clock/ID ports;
- replay, idempotency, conflict, cancellation, and revision tests.

Exit criterion: complete A → B → result → revision/accept flow passes without VS Code, Codex, network, or filesystem dependencies.

## Phase 2 — Runtime contract and Codex app-server

Deliverables:

- Runtime Adapter contract test suite;
- supervised app-server process lifecycle;
- initialize, thread start/resume, turn start, delta, completion, failure, interrupt, and approval mapping;
- normalized events and unknown-event quarantine;
- fake Runtime for deterministic tests;
- separate legacy `codex exec` batch adapter.

Exit criterion: the same contract tests pass against fake Runtime and Codex app-server; restart can resume a persisted Session or deterministically mark it interrupted.

## Phase 3 — Tool Gateway and Project MCP

Deliverables:

- Tool Registry and capability grants;
- Permission Broker;
- read/proposal-only Project MCP server over stdio;
- structured receipts, redaction, timeout, and idempotency handling;
- approval pause/resume tests;
- negative tests proving unauthorized writes fail.

Exit criterion: a Runtime can read an authorized Artifact, propose a patch, pause for approval, and receive an approved/denied result without direct database or secret access.

## Phase 4 — Durable persistence

Deliverables:

- SQLite Event Store;
- transactional append and projection checkpoints;
- project-wide sequence and aggregate revision;
- migrations and corruption recovery;
- YAML/Markdown export/import boundaries;
- JSON prototype migration tool.

Exit criterion: kill/restart/replay yields the same Agents, Sessions, Runs, Delegations, approvals, messages, and Canvas projections.

## Phase 5 — VS Code application shell

Deliverables:

- thin Extension Host composition root;
- versioned postMessage bridge with runtime schema validation;
- query/snapshot/subscription API;
- Canvas, conversation, Current Work, activity, and approval projections;
- responsive and accessibility tests.
- product information architecture from `docs/design/product-and-ui-spec.md`;
- removal of legacy mixed-level `More`, scenario-specific starter controls, and empty Task/Artifact creation;
- Project menu, selected-object contextual actions, and onboarding/templates as separate surfaces.

Exit criterion: Webview contains no orchestration or business-state mutations; malformed/stale commands are rejected; direct conversation and Stop state pass Electron integration tests.

UI exit also requires the 375/768/1024/1440 px layout matrix, keyboard navigation, an obvious close path from Agent settings, and no domain-empty object on a new Canvas.

Current foundation: live Host/Webview messages use a required version-1 envelope; malformed and incompatible UI commands are rejected; Core View owns status and semantic-edge derivation. Webview now consumes `core.snapshot` for the direct-conversation vertical slice, including Agent creation, message-triggered Run scheduling, Runtime lifecycle, and Stop acknowledgement. Legacy messages/layout are still published as a compatibility view, and the in-memory Core Event Store must become durable before the old Run model is removed.

## Phase 6 — Multi-Agent product flow

Deliverables:

- user-created and Agent-proposed delegations;
- Handoff Packet compiler;
- concurrency limits, budgets, leases, and revision loops;
- evidence and acceptance UX;
- CV/internship and software-development reference scenarios.

Exit criterion: user can answer who requested work, who is executing, exact goal, permissions, evidence, and result within ten seconds; no manual transcript copying is required.

## Phase 7 — External interoperability

Only after the local Core is stable:

- ACP adapter for alternative coding Agents;
- A2A gateway for independently hosted Agents;
- optional AG-UI or daemon transport for non-VS Code clients;
- authenticated remote MCP connections;
- remote execution and multi-user design.

Each adapter must translate into internal commands/events and pass conformance tests. External protocol objects never become the Domain model.

## Build order inside each phase

1. schema and invariant;
2. failing contract test;
3. minimal implementation;
4. failure/recovery tests;
5. observability and structured errors;
6. adapter integration;
7. UI only after headless proof.

## Explicit non-goals before Phase 5

- more Canvas node types;
- visual workflow editor features;
- marketplace/discovery UI;
- cloud synchronization;
- Agent personality customization beyond schema needs;
- additional Task/Artifact UI without a proven domain requirement.

