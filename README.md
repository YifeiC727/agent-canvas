# Agent Canvas

**Work with a team of AI agents in VS Code, and check their work before it counts.**

![Agent Canvas: a canvas of agents and the handoffs between them, with the selected agent's work and evidence on the right](docs/images/agent-canvas-overview.png)

In Agent Canvas you set up a few agents, such as a planner, a frontend engineer and a QA reviewer. They hand tasks to each other, and every handoff shows up on a canvas. When an agent says it is done, the result waits for you. You look at what it changed, then accept it or ask for a revision.

[Download the latest VSIX](https://github.com/YifeiC727/agent-canvas/releases/latest) · [Product brief](docs/agent-canvas-prd.md) · [Architecture](docs/architecture/architecture-v1.md)

## The problems

![Where today's multi-agent setups break down](docs/images/agent-canvas-problems.png)

People already use several agents at once, in three common ways. Each one breaks down in its own place.

1. **Several chat windows.** This is what most people do today. Each agent is its own chat, so you are the messenger. You copy context from one chat to the next, and you can't see who is doing what.
   In Agent Canvas, a **handoff** carries the goal and the context to the next agent, along with a "done when" rule. You stop copying.
2. **One chat with subagents, as in Claude Code or Codex.** The main agent tells each subagent what to do and decides when it is done. You get back one combined summary.
   In Agent Canvas, **you decide**. Every agent keeps its own chat, and a result waits for you with its evidence, such as the files the agent edited and the commands it ran. Nothing counts as done until you accept it.
3. **Parallel agent managers, such as Codex app threads or Antigravity.** Each agent works on its own task and reports only to you. Agents can't pass work to each other, so you route it by hand.
   In Agent Canvas, **agents hand work to each other**, for example from a planner to an engineer to a QA reviewer. The canvas shows the whole chain.

## How it compares

![Comparison with other ways to use several agents](docs/images/agent-canvas-comparison.png)

Agent Canvas is also not a workflow builder. In a workflow builder you draw a pipeline first, and then it runs on its own. In Agent Canvas you work with the agents the whole time, and you can see and open every handoff.

## Results

![Results](docs/images/agent-canvas-results.png)

| Result | What it means |
| --- | --- |
| **0** manual context copy-pastes per cross-agent project | Handoffs carry the context, so nothing is pasted between chats. |
| **< 10 sec** to see who is doing what | One look at the canvas shows each agent and each handoff. |
| **≥ 80%** of cross-agent information goes through handoffs, artifacts, or decisions | Information is shared on purpose, so it can be checked later. |
| **100%** of final conclusions trace back to an agent, a run, and evidence | Every result shows where it came from. |

## How you use it

1. Create agents and give each one a role.
2. Talk to any agent in its own conversation.
3. Delegate a task from one agent to another. Write the goal and a "done when" rule.
4. The receiving agent starts a real run through Codex or the OpenAI Agents SDK. The canvas shows it as running.
5. When the run ends, the result and its evidence wait in the agent panel.
6. Accept the result, or write what needs to change and request a revision.

Other things it does:

- You can stop a run. If the outcome is unknown, the run is marked **interrupted**. It is never marked as a success.
- Project state is saved, and Agent Canvas restores it after VS Code restarts.
- API keys stay in VS Code SecretStorage. The canvas page never sees them.

## Install

### Option A: install the packaged extension

1. Download `agent-canvas-0.7.0.vsix` from [GitHub Releases](https://github.com/YifeiC727/agent-canvas/releases/tag/v0.7.0).
2. In VS Code, open the Command Palette.
3. Run `Extensions: Install from VSIX...` and pick the file.
4. Click the **Agent Canvas** icon in the Activity Bar, then **Open Canvas**.

By default Agent Canvas uses Codex. It finds the official Codex VS Code extension or CLI and uses your signed-in ChatGPT account. You do not need an API key.

To use the OpenAI API instead, set `agentCanvas.runtime` to `openai-api`. Then run `Agent Canvas: Set OpenAI API Key`.

### Option B: run from source

```bash
git clone https://github.com/YifeiC727/agent-canvas.git
cd agent-canvas
npm install
npm run compile
```

Open the folder in VS Code and press `F5`. In the new window, run `Agent Canvas: Open Canvas`.

## Architecture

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

  classDef ui fill:#e3ecff,stroke:#2f5bd3,color:#14204a
  classDef core fill:#ede7fb,stroke:#7048c8,color:#2a1a52
  classDef key fill:#7048c8,stroke:#4b2a99,color:#ffffff,font-weight:bold
  classDef runtime fill:#dff3ee,stroke:#1f8a6d,color:#0f3d31
  classDef future fill:#f4f4f4,stroke:#9a9a9a,color:#666666,stroke-dasharray:4 3
  classDef cap fill:#fff1e0,stroke:#d9822b,color:#5a3410
  classDef store fill:#e9f5e1,stroke:#4f9a2f,color:#1f3d12

  class UI,BRIDGE ui
  class API,SCHED,TOOLS,PROJ core
  class ORCH,CTX,POLICY key
  class CODEX,SDK runtime
  class ACP,A2A future
  class PROJECT,MCP,WORKSPACE,CONNECTORS cap
  class EVENTS,READ,MANIFEST,ARTIFACTS store

  style VSCode fill:#f5f8ff,stroke:#2f5bd3,color:#2f5bd3
  style Core fill:#f8f5ff,stroke:#7048c8,color:#7048c8
  style Persistence fill:#f5fbf1,stroke:#4f9a2f,color:#4f9a2f
  style Runtimes fill:#f2fbf8,stroke:#1f8a6d,color:#1f8a6d
  style Capability fill:#fffaf3,stroke:#d9822b,color:#d9822b
```

The purple boxes are the core of the product. The **orchestrator** owns every delegation. The **context compiler** decides what each agent may see. The **permission broker** checks every tool call. Dashed boxes are planned.

The canvas and the agent panel run in a VS Code webview. The extension host checks every command from the webview, starts the runs and stores the project state.

Each handoff starts a tracked run. The run gets only the context that the handoff shares. A runtime adapter turns Codex or OpenAI events into one shared format. Files the agent changed and commands it ran are saved as evidence.

Project state is saved in `.agent-canvas/project.json`. That folder is in `.gitignore`, because it can contain project context.

This is the v1 architecture. I am building the event-sourced core next to the current UI, and the UI moves to it one part at a time after each part passes headless tests. See [architecture-v1.md](docs/architecture/architecture-v1.md) for details.

## Trust rules

- An agent's text cannot create a handoff or claim that a tool ran. Only real runtime events count.
- Direct messages stay private unless a handoff references them.
- The receiving agent gets a short, bounded summary, not the sender's full chat.
- Getting a result and accepting it are two separate steps.
- The panel shows what the agent did and the evidence for it. It does not show the model's private reasoning.

## Development

```bash
npm run check          # type checks for the extension and the Domain Core
npm test               # 37 domain tests + a Codex runtime smoke test
npm run package        # build the VSIX
```

The tests cover context isolation, permission denial, review of delegated work, scheduler limits, cancellation races, replay, recovery after a restart, corrupt records and interrupted runs.

## Roadmap

- Connect the Domain Core to the canvas.
- Run Codex through app-server sessions instead of batch runs.
- Ask the user before an agent uses a tool that needs permission.
- Store events in SQLite.
- Add VS Code integration tests for restart and approval recovery.
- Publish to the VS Code Marketplace.

More detail: [development roadmap](docs/development-roadmap.md), [implementation and test plan](docs/implementation-and-test-plan.md), [architecture decisions](docs/adr/README.md).

## About the screenshots

The screenshots show a made-up "checkout redesign" project. They are not from a real codebase.

## Release history

**v0.7.0** is the first version you can install. It has persistent agent conversations and real tracked runs. You can review results with their evidence, then accept them or ask for a revision. It supports Codex and the OpenAI API, and stores keys in SecretStorage.

## License

[MIT](LICENSE)
