# Agent Canvas Development Roadmap

Status: active execution order  
Planning unit: use cases in `product/use-case-catalog.md`

## Milestone 1 — Reliable direct conversation

Cases: C1, C4, C8.

- finish Run terminal commands/events: success, failure, cancellation acknowledgement, interruption;
- define Runtime port and deterministic Fake Runtime;
- build orchestration loop using Scheduler and Context Compiler;
- prove streaming/activity normalization, per-Session exclusion, Project concurrency, Stop, disconnect, and retry.

Exit: direct conversation completes, fails, stops, and recovers headlessly with no VS Code/provider dependency.

## Milestone 2 — Truthful multi-Agent delegation

Cases: C2, C3, C5, C11.

- structured DelegationProposal and policy/confirmation path;
- Handoff Packet compiler with explicit references;
- target Run result/failure propagation;
- question/answer and explicit sharing into active Delegation;
- revision/accept/cancel and active/history graph projections.

Exit: user can verify that A→B collaboration really occurred and review every attempt without transcript copying.

## Milestone 3 — Resources, tools, and approvals

Cases: C6, C7.

- Artifact attach/import/produce/promote/version/archive model;
- ToolInvocation and Approval aggregates;
- Tool Gateway, capability grants, receipts, redaction, and Project MCP;
- provenance and lineage projections.

Exit: a verified resource can enter a Context Package, a Run can propose/produce output, and consequential writes pause for approval.

## Milestone 4 — Durable local product

- SQLite Event Store, migrations, snapshots/checkpoints, corruption handling;
- Runtime process supervision and Codex app-server adapter contract;
- restart/resume/interrupted behavior;
- prototype JSON migration and human-readable export.

Exit: process kill and VS Code reload reproduce trustworthy Project state.

## Milestone 5 — New VS Code shell

- versioned Webview bridge and thin Extension Host composition root;
- active collaboration Canvas, direct conversation, Work inspector, Project settings;
- responsive/accessibility matrix and Electron E2E;
- remove the legacy 0.7 state machine after migration evidence.

Exit: C1–C8 pass through the installed extension; Canvas has no decorative domain objects or mixed-level menus.

## Milestone 6 — Product validation and interoperability

- CV/internship and software-project acceptance fixtures without permanent scenario controls;
- policy topology (C9) only after delegation UX is proven;
- ACP/A2A/remote adapters only after local contracts pass;
- evaluate whether real usage justifies Work Item.

## Current iteration

Completed evidence:

- cancellation acknowledgement and distinct Run terminal events;
- provider-neutral Runtime port and deterministic Fake Runtime;
- RunCoordinator for authorized context, direct completion, delegated result-ready, and missing-terminal interruption;
- Agent-originated DelegationProposal with user approval/rejection and no pre-approval Run/context sharing.
- deterministic Handoff Packet and authorized Delegation question/answer with a visible `waiting_input` domain state;
- two-phase answer delivery: persisted answer → Runtime acknowledgement → resumed Run, with interruption on delivery failure;
- structured Runtime question/pause/resume mapping through RunCoordinator and Fake Runtime;
- thirty-four passing Domain/application tests plus Runtime smoke tests.
- bidirectional version-1 Host/Webview envelopes, runtime command validation, and a framework-independent Core View projector.

Next:

1. make the Extension Host composition root publish the new Core View instead of legacy `ProjectState`;
2. expose queued/working/waiting/review/terminal states in the new shell;
3. implement the Codex app-server adapter against the proven pause/resume contract;
4. policy-based proposal auto-approval only after explicit capability grants exist;
5. remove the legacy delegation path after parity and bridge contract tests pass.

The bridge foundation now rejects unversioned, incompatible, unknown, and malformed UI commands. Core View derives Agent, Run, Delegation, Question, and semantic-edge states, including `awaiting_answer`, `delivering`, and `delivered`.

The first live vertical slice is connected: Extension Host hydrates legacy Agent identities into Core, new Agent creation and direct user messages enter Orchestrator, Runtime start/success/failure/cancellation update the same Core Run, and Webview status prefers `core.snapshot`. Legacy messages and layout remain compatibility views. Core events are still in-memory for the panel lifetime; durable Event Store replacement is required before legacy Run history can be removed.

