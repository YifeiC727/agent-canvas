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

## How it works

![How Agent Canvas works](docs/images/agent-canvas-architecture.png)

The canvas and the agent panel run in a VS Code webview. The extension host checks every command from the webview, starts the runs and stores the project state.

Each handoff starts a tracked run. The run gets only the context that the handoff shares. A runtime adapter turns Codex or OpenAI events into one shared format. Files the agent changed and commands it ran are saved as evidence.

Project state is saved in `.agent-canvas/project.json`. That folder is in `.gitignore`, because it can contain project context.

I am also building an event-sourced Domain Core next to the current UI. It will own agents, runs and delegations, and it makes replay and recovery testable. The UI moves to it one part at a time, after each part passes headless tests. The [target architecture](docs/architecture/agent-canvas-v1.png) shows the full design.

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
