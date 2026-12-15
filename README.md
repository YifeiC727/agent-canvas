# Agent Canvas

**A local-first control plane for multi-agent work inside VS Code.**

Agent Canvas makes delegation inspectable. Instead of treating an agent's message as proof that work happened, it records the handoff, starts a real runtime run, preserves observable evidence, and keeps the result pending until a person accepts it or asks for revision.

> `v0.7.0` is an early, installable prototype. The interaction shell works today; the event-sourced Domain Core is being integrated behind it.

[Download the latest VSIX](https://github.com/YifeiC727/agent-canvas/releases/latest) · [Read the product brief](docs/agent-canvas-prd.md) · [See the architecture](docs/architecture/architecture-v1.md)

## Why this exists

Multi-agent systems become difficult to trust when coordination lives only in chat transcripts. It becomes hard to answer basic questions:

- Who requested the work, and who is actually running it?
- What context crossed the agent boundary?
- Which files, commands, or tools support the result?
- Is the work complete, failed, interrupted, or waiting for review?
- What survives when VS Code restarts?

Agent Canvas turns those questions into explicit product objects: **Agent, Session, Run, Delegation, Evidence, Review, and Decision**.

## The workflow

```text
Create agents → delegate a scoped goal → run through Codex or OpenAI
      ↓                    ↓                       ↓
 independent         explicit context        observable events
 conversations       + done-when rule        + terminal state
      └────────────────────┬──────────────────────┘
                           ↓
                 review → accept or revise
```

In the canvas, a collaboration edge is not decorative. Selecting it opens the target conversation, the current run, the acceptance criterion, and the evidence available for review.

## What you can do in v0.7.0

- Create, move, and persist independent Agent nodes.
- Keep a separate conversation and runtime state for each Agent.
- Delegate a goal with context and a concrete `Done when` criterion.
- Start tracked work through the Codex runtime or the OpenAI Agents SDK adapter.
- Inspect directional collaboration, active work, runtime failures, and evidence.
- Stop an active run without silently relabeling an unknown outcome as success.
- Keep completed delegations in `Result ready` until a person accepts or revises them.
- Recover persisted project state and mark abandoned runs as interrupted after reload.
- Store API credentials in VS Code SecretStorage rather than project files or the Webview.
- Initialize a Project Constitution and Decision Log.

## Product targets

| Target | Why it matters |
| --- | --- |
| **0** manual context copy-pastes per cross-agent project | Coordination should move through typed handoffs, not transcript surgery. |
| **< 10 sec** to identify who is doing what | Ownership and run state should be legible at a glance. |
| **≥ 80%** of cross-agent information through Handoffs, Artifacts, or Decisions | Shared context should be deliberate and auditable. |
| **100%** of final conclusions traceable to Agent, Run, and evidence | A result without provenance is not reviewable. |

These are product targets for the v1 workflow, not claims about a completed production deployment.

## Install the preview

### Option A — install the packaged extension

1. Download `agent-canvas-0.7.0.vsix` from [GitHub Releases](https://github.com/YifeiC727/agent-canvas/releases/tag/v0.7.0).
2. In VS Code, open the Command Palette.
3. Run `Extensions: Install from VSIX...` and select the downloaded file.
4. Select the **Agent Canvas** icon in the Activity Bar, then choose **Open Canvas**.

The default runtime is `codex`. It discovers the official Codex VS Code extension or CLI and reuses its signed-in ChatGPT account. No API key is required.

To use the OpenAI API adapter instead, set `agentCanvas.runtime` to `openai-api`, then run `Agent Canvas: Set OpenAI API Key`. The key is stored in VS Code SecretStorage.

### Option B — run from source

```bash
git clone https://github.com/YifeiC727/agent-canvas.git
cd agent-canvas
npm install
npm run compile
```

Open the folder in VS Code, press `F5`, and run `Agent Canvas: Open Canvas` in the Extension Development Host.

## Architecture

![Agent Canvas target architecture](https://github.com/YifeiC727/agent-canvas/raw/main/docs/architecture/agent-canvas-v1.png)

The architecture separates product truth from the interface:

- **Domain Core** owns Agents, Sessions, Runs, Delegations, approvals, and terminal-state rules.
- **Orchestrator** validates commands and creates auditable events.
- **Context Compiler** sends only authorized project and active-delegation context.
- **Runtime adapters** translate Codex or OpenAI events into a shared internal contract.
- **Event Store + projections** make replay, recovery, idempotency, and audit history testable.
- **VS Code Extension Host** owns secrets, workspace access, and the Webview boundary.

The current UI still contains the legacy 0.7 state machine. The new Domain Core is built beside it and replaces vertical slices only after their contracts pass headless tests.

## Trust and permission model

- Agent text cannot create a delegation or claim that a tool ran.
- Direct messages remain private until explicitly referenced by a handoff.
- A target Agent receives bounded references, not the source Agent's full transcript.
- Webview code never receives API credentials.
- Unknown runtime outcomes become `interrupted`, not fabricated success or failure.
- Results and acceptance are distinct state transitions.
- Chain-of-thought is not exposed; the product shows observable state and evidence instead.

## Development and validation

```bash
npm run check          # extension + Domain Core type checks
npm test               # Domain/application tests + Codex runtime smoke test
npm run package        # build the installable VSIX
```

The test suite exercises context isolation, permission denial, delegation review, scheduler limits, cancellation races, deterministic replay, durable restart recovery, corrupt-record handling, and runtime interruption semantics.

## Project state

The preview stores workspace state at:

```text
.agent-canvas/project.json
```

That directory is ignored by default. It may contain project context and should not be committed accidentally.

## Roadmap

- Wire the event-sourced Domain Core into the VS Code Webview.
- Move the default Codex adapter from batch execution to app-server sessions.
- Add explicit tool-permission and approval surfaces.
- Persist the v1 Event Store in SQLite with migrations and checkpoints.
- Add VS Code integration tests for restart, focus, rendering, and approval recovery.
- Package a polished demo workspace and 30–60 second product walkthrough.
- Publish to the VS Code Marketplace after the preview install path stabilizes.

See [the development roadmap](docs/development-roadmap.md), [implementation and test plan](docs/implementation-and-test-plan.md), and [architecture decisions](docs/adr/README.md) for the working design record.

## Release history

### v0.7.0 — installable interaction prototype

Persistent Agent conversations, real tracked delegation runs, evidence-aware review, revision and acceptance, Codex/OpenAI runtime options, SecretStorage credentials, and the first event-sourced Domain Core contracts.

## License

[MIT](LICENSE)
