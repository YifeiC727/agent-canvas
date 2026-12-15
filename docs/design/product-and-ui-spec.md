# Agent Canvas Product and UI Specification

Status: active design contract  
Applies to: the target VS Code application shell and every interim prototype change

## 1. Product promise

Agent Canvas makes multi-Agent work direct, observable, and trustworthy inside a Project. A user must be able to:

1. talk directly to a selected Agent;
2. see whether that Agent is idle, thinking, using a tool, waiting, delegating, reviewing, complete, failed, or stopped;
3. verify that a claimed collaboration corresponds to a persisted Delegation and Run;
4. understand what context was shared and what remains private;
5. stop or review active work without navigating away.

The Canvas is a projection of verified domain state. It is not a generic whiteboard and it does not display decorative objects.

Task, Artifact, and edge semantics are defined in `docs/product/task-artifact-and-graph-model.md`. Spatial proximity is view state only.

## 2. Information architecture

### Level 1 — daily primary actions

These remain visible because they are frequent and have an unambiguous target:

- create an Agent;
- select an Agent;
- open its direct conversation;
- send a message;
- stop the selected active Run;
- approve or reject a visible pending action.

### Level 2 — contextual actions

These appear only when their owning object is selected:

- configure the selected Agent;
- share selected information;
- delegate from the selected Agent;
- inspect a Run, Delegation, evidence item, or approval;
- request revision or accept a result.

Agent configuration is a drawer or modal with a labelled close action. It must never displace the conversation without making the return path obvious.

### Level 3 — project management

These live in a dedicated Project menu or Settings surface:

- Project settings and runtime configuration;
- memory and context policy;
- integrations and permissions;
- import/export;
- diagnostics.

The menu label must describe its scope, for example `Project`, rather than the catch-all label `More`.

### Level 4 — onboarding and templates

Templates are shown only in first-run onboarding or a deliberately opened template gallery. They are examples, never permanent global commands. Scenario-specific presets such as `CV starter team` must not appear in the standard toolbar or Project menu.

## 3. Menu admission rules

An action may share a menu only when all of the following match:

- semantic owner (Project, Agent, Run, or selected content);
- frequency band;
- permission boundary;
- expected consequence.

Creation, settings, credentials, templates, and diagnostics are not peers merely because they are used infrequently. A menu must not become an overflow bin.

The legacy prototype entries are classified as follows:

| Legacy entry | Decision | Correct destination |
|---|---|---|
| Create CV starter team | Remove | Optional template gallery after reference scenario is proven |
| Initialize project memory | Remove from toolbar | Project settings, after memory lifecycle exists |
| Add optional task | Remove | No UI until Task has an accepted domain requirement |
| Add optional artifact | Remove | No UI until Artifact passes the Feature Gate |
| Configure optional API key | Move | Runtime settings; not a Canvas creation action |

Until a real Project Settings surface exists, the legacy shell exposes no overflow/Project menu rather than presenting premature actions.

## 4. Required screen regions

The target desktop shell has four responsibilities, not four permanent columns:

1. **Project header** — Project identity, runtime health, Project menu.
2. **Canvas** — Agents and verified collaboration routes.
3. **Conversation** — selected Agent identity, direct transcript, composer, and current Run control.
4. **Work inspector** — contextual Run, Delegation, evidence, and approval detail.

The Work inspector is collapsible and selection-driven. At constrained widths, Canvas and Conversation become switchable views and the inspector becomes a drawer. No essential control may fall below an unbounded page or require horizontal scrolling.

## 5. State and collaboration semantics

### Agent status

Status text and icon are both required; color alone is insufficient. The allowed user-facing states are:

- Idle;
- Queued;
- Working;
- Using tool: `<tool>`;
- Waiting for approval;
- Delegating to `<Agent>`;
- Reviewing `<Agent>` result;
- Completed;
- Failed;
- Stopping;
- Stopped;
- Interrupted.

When a Run is active, the composer submit control becomes a clearly labelled Stop control. `Stopping` remains visible until the Runtime acknowledges termination or the Run becomes `Interrupted`.

### Collaboration truth

Agent prose such as “I contacted Agent 6” never creates collaboration UI. Presence and connections appear only from persisted `DelegationCreated`, Run, and terminal events. The UI shows requester, executor, goal, shared references, current phase, elapsed time, and result/evidence.

### Reasoning visibility

Private chain-of-thought is not displayed or requested. The product exposes a concise activity trace: plan summary supplied for display, commands, tool calls, approvals, delegated work, evidence, status transitions, results, and errors. This is the inspectable product record.

## 6. Empty-state and object rules

- A blank Project offers `Create agent` and a short explanation—no synthetic Task or Artifact cards.
- Empty Task or Artifact nodes are forbidden.
- An object appears only when it has an owner, meaningful state, at least one available action, and a domain-backed lifecycle.
- Optional features remain absent rather than disabled clutter.
- Reference workflows use real domain objects and must be removable without changing the core navigation.

## 7. Visual system

Agent Canvas is a VS Code workbench surface. Use VS Code theme variables for color, typography, focus borders, inputs, menus, badges, and hover state. Do not import web fonts or impose a fixed dark palette.

The generated design-system research informs density and accessibility only:

- dense but scannable spacing based on 4/8/12/16/24 px steps;
- one consistent SVG icon family; no emoji used as interface icons;
- visible keyboard focus and complete keyboard operation;
- minimum 4.5:1 text contrast where applicable;
- no layout-shifting hover effects;
- 150–250 ms nonessential transitions and `prefers-reduced-motion` support;
- controls remain usable at 375, 768, 1024, and 1440 px viewport widths.

## 8. UI feature gate

Before a control or visible object is added, its change must include:

1. the user problem and frequency;
2. semantic owner and navigation level;
3. domain command/event source of truth;
4. loading, empty, success, failure, stopping, and interrupted states as applicable;
5. permission and information-scope behavior;
6. keyboard and narrow-layout behavior;
7. an automated behavior test and visual verification plan.

If any answer is missing, the feature stays out of the default Canvas.

## 9. UI acceptance scenarios

- Within ten seconds, a user can identify the selected Agent and whether it is actually working.
- During delegation, the route and target Run appear without relying on transcript claims.
- Opening Agent settings always presents an obvious close/back action and preserves conversation position.
- At 375 px, the user can switch Canvas/Conversation, send or stop, and return without horizontal scrolling.
- A new Project contains no Task, Artifact, or scenario-specific team until the user deliberately creates a supported object or chooses a template.
- The Project menu contains only project-owned actions and no mixed-level overflow entries.

