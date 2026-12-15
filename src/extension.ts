import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { CodexRuntime } from './codexRuntime';
import { ProjectStore } from './projectStore';
import { ActivityEvent, AgentRun, BRIDGE_PROTOCOL_VERSION, CanvasAgent, CanvasArtifact, CanvasTask, ChatMessage, Handoff, HostEventBody, ProjectState, UiCommand, isUiCommand } from './protocol';
import { OpenAIAgentsRuntime } from './runtime';
import { CoreHost } from './coreHost';
import { FileEventStore, InMemoryEventStore } from '../packages/application/src';

let activePanel: vscode.WebviewPanel | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const open = vscode.commands.registerCommand('agentCanvas.open', () => openCanvas(context));
  const create = vscode.commands.registerCommand('agentCanvas.createAgent', async () => {
    const panel = openCanvas(context);
    await panel.webview.postMessage({ protocolVersion: BRIDGE_PROTOCOL_VERSION, type: 'command.createAgent' });
  });
  const setApiKey = vscode.commands.registerCommand('agentCanvas.setApiKey', () => configureApiKey(context));
  const clearApiKey = vscode.commands.registerCommand('agentCanvas.clearApiKey', async () => {
    await context.secrets.delete('agentCanvas.openaiApiKey');
    void vscode.window.showInformationMessage('Agent Canvas OpenAI API key cleared.');
  });
  const projectView = vscode.window.registerTreeDataProvider('agentCanvas.projectView', new ProjectTreeProvider());
  context.subscriptions.push(open, create, setApiKey, clearApiKey, projectView);
}

export function deactivate(): void {}

function resolveCodexExecutable(): string {
  const configured = vscode.workspace.getConfiguration('agentCanvas').get<string>('codexPath', '').trim();
  if (configured) return configured;
  const platform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
  const executable = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const candidates = vscode.extensions.all
    .filter(item => item.id.toLowerCase() === 'openai.chatgpt')
    .map(item => path.join(item.extensionPath, 'bin', `${platform}-${process.arch}`, executable));

  // VS Code launched from Finder often has no `codex` on PATH. Also scan the
  // standard extension directory in case the OpenAI extension has not yet
  // been registered when this extension activates.
  const extensionRoot = path.join(os.homedir(), '.vscode', 'extensions');
  if (fs.existsSync(extensionRoot)) {
    for (const entry of fs.readdirSync(extensionRoot)) {
      if (entry.startsWith('openai.chatgpt-')) {
        candidates.push(path.join(extensionRoot, entry, 'bin', `${platform}-${process.arch}`, executable));
      }
    }
  }
  const candidate = candidates.find(item => fs.existsSync(item));
  if (candidate) return candidate;
  return 'codex';
}

class ProjectTreeProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.TreeItem[] {
    const open = new vscode.TreeItem('Open Canvas', vscode.TreeItemCollapsibleState.None);
    open.iconPath = new vscode.ThemeIcon('layout');
    open.command = { command: 'agentCanvas.open', title: 'Open Canvas' };

    const create = new vscode.TreeItem('Create Agent', vscode.TreeItemCollapsibleState.None);
    create.iconPath = new vscode.ThemeIcon('add');
    create.command = { command: 'agentCanvas.createAgent', title: 'Create Agent' };

    const key = new vscode.TreeItem('Optional API Key', vscode.TreeItemCollapsibleState.None);
    key.iconPath = new vscode.ThemeIcon('key');
    key.description = 'Codex runtime needs none';
    key.command = { command: 'agentCanvas.setApiKey', title: 'Set OpenAI API Key' };
    return [open, create, key];
  }
}

function openCanvas(context: vscode.ExtensionContext): vscode.WebviewPanel {
  if (activePanel) {
    activePanel.reveal(vscode.ViewColumn.One);
    return activePanel;
  }

  const panel = vscode.window.createWebviewPanel(
    'agentCanvas',
    'Agent Canvas',
    vscode.ViewColumn.One,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')]
    }
  );
  activePanel = panel;
  panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'agent-canvas.svg');
  panel.webview.html = webviewHtml(panel.webview, context.extensionUri);

  const store = new ProjectStore();
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  const projectId = workspaceFolder?.uri.toString() ?? 'agent-canvas:untitled';
  const eventStore = workspaceFolder
    ? new FileEventStore(path.join(workspaceFolder.uri.fsPath, '.agent-canvas', 'events-v1.jsonl'))
    : new InMemoryEventStore();
  const coreHost = new CoreHost(projectId, eventStore);
  const openAIRuntime = new OpenAIAgentsRuntime();
  const activeRuns = new Map<string, { controller: AbortController; runId: string; coreRunId?: string }>();
  let state: ProjectState;
  let mutation = Promise.resolve();

  const send = (event: HostEventBody) => panel.webview.postMessage({ protocolVersion: BRIDGE_PROTOCOL_VERSION, ...event });
  const persist = async () => {
    await store.save(state);
    await send({ type: 'state.snapshot', payload: state });
    await send({ type: 'core.snapshot', payload: coreHost.view() });
  };

  const activity = (event: Omit<ActivityEvent, 'id' | 'createdAt'>) => {
    state.activities.push({ ...event, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  };

  const enqueue = (work: () => Promise<void>) => {
    mutation = mutation.then(work).catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      await send({ type: 'state.error', payload: { message } });
    });
    return mutation;
  };

  const launchRun = (
    agent: CanvasAgent,
    assistantMessage: ChatMessage,
    content: string,
    priorMessages: ChatMessage[],
    handoffId?: string,
    coreRunId?: string
  ) => {
    const previous = activeRuns.get(agent.id);
    previous?.controller.abort();
    const controller = new AbortController();
    const handoff = handoffId ? state.handoffs.find(item => item.id === handoffId) : undefined;
    const run: AgentRun = {
      id: crypto.randomUUID(),
      agentId: agent.id,
      handoffId,
      triggeredByAgentId: handoff?.sourceAgentId,
      runtime: 'pending',
      input: content,
      status: 'running',
      startedAt: new Date().toISOString(),
      evidence: []
    };
    state.runs.push(run);
    if (handoff) handoff.runId = run.id;
    if (coreRunId) coreHost.startRun(coreRunId);
    activeRuns.set(agent.id, { controller, runId: run.id, coreRunId });
    activity({ agentId: agent.id, relatedAgentId: handoff?.sourceAgentId, handoffId, runId: run.id, kind: 'run.started', summary: `${agent.name} started a Codex run.` });
    void enqueue(persist);

    void (async () => {
      const configuration = vscode.workspace.getConfiguration('agentCanvas');
      const runtimeChoice = configuration.get<string>('runtime', 'codex');
      run.runtime = runtimeChoice;
      const apiKey = runtimeChoice === 'openai-api'
        ? await context.secrets.get('agentCanvas.openaiApiKey')
        : undefined;
      if (runtimeChoice === 'openai-api' && !apiKey) {
        await enqueue(async () => {
          run.status = 'failed';
          run.endedAt = new Date().toISOString();
          run.resultSummary = 'OpenAI API key is not configured.';
          if (activeRuns.get(agent.id)?.runId === run.id) agent.status = 'waiting';
          if (handoff) handoff.status = 'failed';
          const source = handoff ? state.agents.find(item => item.id === handoff.sourceAgentId) : undefined;
          if (source?.status === 'waiting') source.status = 'idle';
          assistantMessage.content = 'The OpenAI API key is not set. Run "Agent Canvas: Set OpenAI API Key", then send your message again.';
          if (coreRunId) coreHost.failRun(coreRunId, 'OpenAI API key is not configured.');
          if (handoff) state.messages.push({ id: crypto.randomUUID(), agentId: handoff.sourceAgentId, role: 'system', content: `Delegation failed ← ${agent.name}\nOpenAI API key is not configured for the selected runtime.`, createdAt: run.endedAt! });
          activity({ agentId: agent.id, relatedAgentId: handoff?.sourceAgentId, handoffId, runId: run.id, kind: handoff ? 'delegation.failed' : 'run.failed', summary: assistantMessage.content });
          await persist();
          await send({ type: 'runtime.unconfigured', payload: { message: assistantMessage.content } });
        });
        if (activeRuns.get(agent.id)?.runId === run.id) activeRuns.delete(agent.id);
        return;
      }

      try {
        const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!workspacePath) throw new Error('Open a folder or workspace before running an Agent.');
        const model = configuration.get<string>('model', 'gpt-5-mini');
        // Resolve at run time so installing/updating the OpenAI extension does
        // not leave this panel holding a stale fallback path.
        const runtime = runtimeChoice === 'openai-api'
          ? openAIRuntime
          : new CodexRuntime(resolveCodexExecutable());
        await runtime.run({
          agent,
          input: content,
          priorMessages,
          model,
          apiKey,
          workspacePath,
          sessionId: runtimeChoice === 'codex' ? agent.runtimeSessionId : undefined,
          signal: controller.signal,
          onSession: sessionId => {
            void enqueue(async () => {
              agent.runtimeSessionId = sessionId;
              run.sessionId = sessionId;
              await persist();
            });
          },
          onDelta: delta => {
            void enqueue(async () => {
              assistantMessage.content += delta;
              await send({
                type: 'message.delta',
                payload: { agentId: agent.id, messageId: assistantMessage.id, delta }
              });
            });
          },
          onEvidence: evidence => {
            void enqueue(async () => {
              const recorded = { ...evidence, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
              run.evidence.push(recorded);
              activity({
                agentId: agent.id,
                relatedAgentId: handoff?.sourceAgentId,
                handoffId,
                runId: run.id,
                kind: 'run.evidence',
                summary: `${recorded.label}: ${recorded.detail}`
              });
              await persist();
            });
          }
        });
        if (!assistantMessage.content.trim()) {
          throw new Error('Runtime exited without producing an agent response. The run was not accepted as completed.');
        }
        await enqueue(async () => {
          if (coreRunId) {
            coreHost.recordAgentMessage(agent.id, assistantMessage.content.trim());
            coreHost.succeedRun(coreRunId, assistantMessage.content.trim());
          }
          run.status = 'completed';
          run.endedAt = new Date().toISOString();
          run.resultSummary = assistantMessage.content.trim().slice(0, 500) || 'Completed without a text result.';
          if (activeRuns.get(agent.id)?.runId === run.id) agent.status = 'idle';
          if (handoff) handoff.status = 'review';
          if (handoff) {
            const source = state.agents.find(item => item.id === handoff.sourceAgentId);
            if (source?.status === 'waiting' && !state.handoffs.some(item => item.id !== handoff.id && item.sourceAgentId === source.id && item.status === 'running')) source.status = 'idle';
            const evidenceSummary = run.evidence.length
              ? run.evidence.map(item => `${item.label}: ${item.detail}${item.status ? ` (${item.status})` : ''}`).join('\n')
              : 'No structured evidence produced.';
            state.messages.push({
              id: crypto.randomUUID(),
              agentId: handoff.sourceAgentId,
              role: 'system',
              content: `Delegation result ready ← ${agent.name}\nRequested action: ${handoff.requestedAction}\nDone when: ${handoff.acceptanceCriteria || 'No explicit acceptance criteria.'}\n\nResult\n${run.resultSummary}\n\nEvidence\n${evidenceSummary}\n\nReview the result against the acceptance criteria, then accept it from Current work.`,
              createdAt: run.endedAt
            });
          }
          activity({ agentId: agent.id, relatedAgentId: handoff?.sourceAgentId, handoffId, runId: run.id, kind: handoff ? 'delegation.result_ready' : 'run.completed', summary: handoff ? `${agent.name} produced a result ready for review.` : `${agent.name} completed the run.` });
          await persist();
        });
      } catch (error) {
        await enqueue(async () => {
          if (controller.signal.aborted) {
            assistantMessage.content ||= 'Run cancelled.';
            run.status = 'cancelled';
            run.endedAt = new Date().toISOString();
            run.resultSummary = assistantMessage.content.trim().slice(0, 500);
            if (coreRunId) coreHost.acknowledgeCancel(coreRunId);
            if (activeRuns.get(agent.id)?.runId === run.id) agent.status = 'idle';
            if (handoff) handoff.status = 'cancelled';
            const source = handoff ? state.agents.find(item => item.id === handoff.sourceAgentId) : undefined;
            if (source?.status === 'waiting' && !state.handoffs.some(item => item.id !== handoff?.id && item.sourceAgentId === source.id && item.status === 'running')) source.status = 'idle';
            activity({ agentId: agent.id, relatedAgentId: handoff?.sourceAgentId, handoffId, runId: run.id, kind: 'run.cancelled', summary: `${agent.name} run was cancelled.` });
          } else {
            const message = error instanceof Error ? error.message : String(error);
            assistantMessage.content ||= `Runtime error: ${message}`;
            run.status = 'failed';
            run.endedAt = new Date().toISOString();
            run.resultSummary = message.slice(0, 500);
            if (coreRunId) coreHost.failRun(coreRunId, message);
            if (activeRuns.get(agent.id)?.runId === run.id) agent.status = 'error';
            if (handoff) handoff.status = 'failed';
            const source = handoff ? state.agents.find(item => item.id === handoff.sourceAgentId) : undefined;
            if (source?.status === 'waiting' && !state.handoffs.some(item => item.id !== handoff?.id && item.sourceAgentId === source.id && item.status === 'running')) source.status = 'idle';
            if (handoff) state.messages.push({ id: crypto.randomUUID(), agentId: handoff.sourceAgentId, role: 'system', content: `Delegation failed ← ${agent.name}\nRequested action: ${handoff.requestedAction}\n\nError\n${message}`, createdAt: run.endedAt });
            activity({ agentId: agent.id, relatedAgentId: handoff?.sourceAgentId, handoffId, runId: run.id, kind: handoff ? 'delegation.failed' : 'run.failed', summary: `${agent.name} run failed: ${message}` });
          }
          await persist();
        });
      } finally {
        if (activeRuns.get(agent.id)?.runId === run.id) activeRuns.delete(agent.id);
      }
    })();
  };

  panel.webview.onDidReceiveMessage((raw: unknown) => {
    if (!isUiCommand(raw)) return;
    void enqueue(async () => {
      if (!state) {
        state = await store.load();
        coreHost.hydrateAgents(state.agents);
        if (reconcileInterruptedState(state)) await store.save(state);
      }
      if (raw.type === 'settings.openApiKey') {
        await configureApiKey(context);
        return;
      }
      if (raw.type === 'project.initializeMemory') {
        await store.initializeMemory();
        void vscode.window.showInformationMessage('Agent Canvas project memory initialized.');
        return;
      }
      if (raw.type === 'run.cancel') {
        const active = activeRuns.get(raw.payload.agentId);
        const run = active ? state.runs.find(item => item.id === active.runId) : undefined;
        if (active && run && run.status === 'running') {
          run.status = 'cancelling';
          activity({
            agentId: run.agentId,
            relatedAgentId: run.triggeredByAgentId,
            handoffId: run.handoffId,
            runId: run.id,
            kind: 'run.cancelling',
            summary: 'Stop requested; waiting for the runtime to exit.'
          });
          if (active.coreRunId) coreHost.requestCancel(active.coreRunId);
          await persist();
          active.controller.abort();
        }
        return;
      }
      await handleCommand(raw, state, persist, send, launchRun, coreHost);
    });
  });

  panel.onDidDispose(() => {
    activeRuns.forEach(run => run.controller.abort());
    activePanel = undefined;
  });

  return panel;
}

function reconcileInterruptedState(state: ProjectState): boolean {
  let changed = false;
  const now = new Date().toISOString();
  for (const run of state.runs) {
    if (run.status !== 'running' && run.status !== 'cancelling') continue;
    run.status = 'interrupted';
    run.endedAt = now;
    run.resultSummary = 'The extension host stopped before this run reached a terminal result.';
    const handoff = run.handoffId ? state.handoffs.find(item => item.id === run.handoffId) : undefined;
    if (handoff?.status === 'running') handoff.status = 'failed';
    state.activities.push({
      id: crypto.randomUUID(),
      agentId: run.agentId,
      relatedAgentId: run.triggeredByAgentId,
      handoffId: run.handoffId,
      runId: run.id,
      kind: 'run.failed',
      summary: 'Run interrupted when the extension host stopped.',
      createdAt: now
    });
    changed = true;
  }
  for (const handoff of state.handoffs) {
    if (handoff.status === 'running') {
      handoff.status = 'failed';
      changed = true;
    }
  }
  for (const agent of state.agents) {
    if (agent.status === 'working' || agent.status === 'waiting') {
      agent.status = 'idle';
      changed = true;
    }
  }
  return changed;
}

async function handleCommand(
  command: UiCommand,
  state: ProjectState,
  persist: () => Promise<void>,
  send: (event: HostEventBody) => Thenable<boolean>,
  launchRun: (
    agent: CanvasAgent,
    assistantMessage: ChatMessage,
    content: string,
    priorMessages: ChatMessage[],
    handoffId?: string,
    coreRunId?: string
  ) => void,
  coreHost: CoreHost
): Promise<void> {
  switch (command.type) {
    case 'ready':
      await send({ type: 'state.snapshot', payload: state });
      await send({ type: 'core.snapshot', payload: coreHost.view() });
      return;
    case 'agent.create': {
      const count = state.agents.length;
      const name = command.payload?.name?.trim() || `Agent ${count + 1}`;
      const role = command.payload?.role?.trim() || 'Project specialist';
      const coreAgent = coreHost.createAgent(name, role);
      const agent: CanvasAgent = {
        id: coreAgent.agentId,
        name,
        role,
        instructions: '',
        status: 'idle',
        position: { x: 80 + (count % 3) * 230, y: 90 + Math.floor(count / 3) * 170 }
      };
      state.agents.push(agent);
      await persist();
      return;
    }
    case 'project.createStarterTeam': {
      if (state.agents.length > 0) return;
      const definitions = [
        ['Job Scout', 'Collects and structures internship opportunities', 'Find factual job information and cite the source artifact.'],
        ['Fit Analyst', 'Evaluates role fit against the candidate profile', 'Separate evidence from assumptions and explain every score.'],
        ['CV Tailor', 'Adapts CV content to a target role', 'Never invent experience; draw claims only from the evidence bank.'],
        ['Skeptical Reviewer', 'Challenges weak, exaggerated, or unsupported claims', 'Act as a rigorous final reviewer and identify missing evidence.']
      ] as const;
      definitions.forEach(([name, role, instructions], index) => {
        state.agents.push({
          id: crypto.randomUUID(),
          name,
          role,
          instructions,
          status: 'idle',
          position: { x: 70 + (index % 2) * 250, y: 70 + Math.floor(index / 2) * 170 }
        });
      });
      state.tasks.push({
        id: crypto.randomUUID(),
        title: 'Analyze target internship',
        description: 'Extract requirements, assess fit, tailor the CV, and review the result.',
        status: 'todo',
        position: { x: 570, y: 100 }
      });
      ['profile.md', 'master-cv.md', 'evidence-bank.md'].forEach((reference, index) => {
        state.artifacts.push({
          id: crypto.randomUUID(),
          title: reference,
          kind: 'file',
          reference,
          position: { x: 570, y: 280 + index * 130 }
        });
      });
      await persist();
      return;
    }
    case 'agent.update': {
      const agent = state.agents.find(item => item.id === command.payload.agentId);
      if (!agent) return;
      agent.name = command.payload.name.trim() || agent.name;
      agent.role = command.payload.role.trim() || agent.role;
      agent.instructions = command.payload.instructions.trim();
      await persist();
      return;
    }
    case 'agent.move': {
      const agent = state.agents.find(item => item.id === command.payload.agentId);
      if (!agent) return;
      agent.position = { x: Math.max(16, command.payload.x), y: Math.max(16, command.payload.y) };
      await persist();
      return;
    }
    case 'task.create': {
      const count = state.tasks.length;
      const task: CanvasTask = {
        id: crypto.randomUUID(),
        title: command.payload?.title?.trim() || `Task ${count + 1}`,
        description: '',
        status: 'todo',
        position: { x: 120 + (count % 3) * 230, y: 280 + Math.floor(count / 3) * 150 }
      };
      state.tasks.push(task);
      await persist();
      return;
    }
    case 'task.move': {
      const task = state.tasks.find(item => item.id === command.payload.taskId);
      if (!task) return;
      task.position = { x: Math.max(16, command.payload.x), y: Math.max(16, command.payload.y) };
      await persist();
      return;
    }
    case 'artifact.create': {
      const count = state.artifacts.length;
      const artifact: CanvasArtifact = {
        id: crypto.randomUUID(),
        title: command.payload?.title?.trim() || `Artifact ${count + 1}`,
        kind: 'note',
        reference: command.payload?.reference?.trim() || '',
        position: { x: 160 + (count % 3) * 230, y: 460 + Math.floor(count / 3) * 140 }
      };
      state.artifacts.push(artifact);
      await persist();
      return;
    }
    case 'artifact.move': {
      const artifact = state.artifacts.find(item => item.id === command.payload.artifactId);
      if (!artifact) return;
      artifact.position = { x: Math.max(16, command.payload.x), y: Math.max(16, command.payload.y) };
      await persist();
      return;
    }
    case 'handoff.create': {
      if (command.payload.sourceAgentId === command.payload.targetAgentId) return;
      const source = state.agents.find(item => item.id === command.payload.sourceAgentId);
      const target = state.agents.find(item => item.id === command.payload.targetAgentId);
      if (!source || !target) return;
      if (target.status === 'working') throw new Error(`${target.name} is already running. Wait for it to finish or stop that run before delegating new work.`);
      const handoff: Handoff = {
        id: crypto.randomUUID(),
        sourceAgentId: source.id,
        targetAgentId: target.id,
        summary: command.payload.summary.trim(),
        requestedAction: command.payload.requestedAction.trim(),
        acceptanceCriteria: command.payload.acceptanceCriteria.trim(),
        revisionCount: 0,
        status: 'running',
        createdAt: new Date().toISOString()
      };
      state.handoffs.push(handoff);
      state.activities.push({
        id: crypto.randomUUID(),
        agentId: source.id,
        relatedAgentId: target.id,
        handoffId: handoff.id,
        kind: 'delegation.started',
        summary: `${source.name} delegated “${handoff.requestedAction || 'Review and continue'}” to ${target.name}.`,
        createdAt: handoff.createdAt
      });
      state.messages.push({
        id: crypto.randomUUID(),
        agentId: target.id,
        role: 'system',
        content: `Handoff from ${source.name}\nSummary: ${handoff.summary || 'No summary provided.'}\nRequested action: ${handoff.requestedAction || 'Review and continue.'}\nDone when: ${handoff.acceptanceCriteria || 'No explicit acceptance criteria.'}`,
        createdAt: handoff.createdAt
      });
      state.messages.push({
        id: crypto.randomUUID(),
        agentId: source.id,
        role: 'system',
        content: `Delegation started → ${target.name}\nRequested action: ${handoff.requestedAction || 'Review and continue.'}\nDone when: ${handoff.acceptanceCriteria || 'No explicit acceptance criteria.'}\nThis is a real runtime run and its status is tracked by Agent Canvas.`,
        createdAt: handoff.createdAt
      });
      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        agentId: target.id,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString()
      };
      state.messages.push(assistantMessage);
      source.status = 'waiting';
      target.status = 'working';
      await persist();
      launchRun(
        target,
        assistantMessage,
        `You received a verified delegation from ${source.name}. ${handoff.requestedAction || 'Review the project and report concrete findings.'}\n\nContext: ${handoff.summary || 'No additional summary.'}\n\nAcceptance criteria: ${handoff.acceptanceCriteria || 'Produce a concrete, evidence-based result.'}`,
        state.messages.filter(message => message.agentId === target.id && message.id !== assistantMessage.id),
        handoff.id
      );
      return;
    }
    case 'handoff.accept': {
      const handoff = state.handoffs.find(item => item.id === command.payload.handoffId);
      if (!handoff || handoff.sourceAgentId !== command.payload.sourceAgentId || handoff.status !== 'review') return;
      handoff.status = 'accepted';
      const source = state.agents.find(item => item.id === handoff.sourceAgentId);
      const target = state.agents.find(item => item.id === handoff.targetAgentId);
      const createdAt = new Date().toISOString();
      state.activities.push({
        id: crypto.randomUUID(),
        agentId: handoff.sourceAgentId,
        relatedAgentId: handoff.targetAgentId,
        handoffId: handoff.id,
        runId: handoff.runId,
        kind: 'delegation.accepted',
        summary: `${source?.name || 'Source agent'} accepted ${target?.name || 'target agent'}’s result.`,
        createdAt
      });
      state.messages.push({
        id: crypto.randomUUID(),
        agentId: handoff.sourceAgentId,
        role: 'system',
        content: `Delegation accepted ✓\n${handoff.requestedAction}`,
        createdAt
      });
      await persist();
      return;
    }
    case 'handoff.revise': {
      const handoff = state.handoffs.find(item => item.id === command.payload.handoffId);
      const feedback = command.payload.feedback.trim();
      if (!handoff || handoff.sourceAgentId !== command.payload.sourceAgentId || handoff.status !== 'review' || !feedback) return;
      const source = state.agents.find(item => item.id === handoff.sourceAgentId);
      const target = state.agents.find(item => item.id === handoff.targetAgentId);
      if (!source || !target) return;
      if (target.status === 'working') throw new Error(`${target.name} is already running. Stop that run before requesting a revision.`);
      handoff.status = 'running';
      handoff.revisionCount = (handoff.revisionCount ?? 0) + 1;
      const createdAt = new Date().toISOString();
      state.activities.push({
        id: crypto.randomUUID(), agentId: source.id, relatedAgentId: target.id, handoffId: handoff.id,
        kind: 'delegation.started', summary: `${source.name} requested revision ${handoff.revisionCount} from ${target.name}.`, createdAt
      });
      state.messages.push({ id: crypto.randomUUID(), agentId: source.id, role: 'system', content: `Revision requested → ${target.name}\n${feedback}`, createdAt });
      state.messages.push({ id: crypto.randomUUID(), agentId: target.id, role: 'system', content: `Revision ${handoff.revisionCount} requested by ${source.name}\nFeedback: ${feedback}\nDone when: ${handoff.acceptanceCriteria || 'Address the feedback with an evidence-based result.'}`, createdAt });
      const assistantMessage: ChatMessage = { id: crypto.randomUUID(), agentId: target.id, role: 'assistant', content: '', createdAt };
      state.messages.push(assistantMessage);
      source.status = 'waiting';
      target.status = 'working';
      await persist();
      launchRun(
        target,
        assistantMessage,
        `Revise your delegated result.\n\nOriginal goal: ${handoff.requestedAction}\nAcceptance criteria: ${handoff.acceptanceCriteria || 'Produce a concrete, evidence-based result.'}\nRevision feedback: ${feedback}`,
        state.messages.filter(message => message.agentId === target.id && message.id !== assistantMessage.id),
        handoff.id
      );
      return;
    }
    case 'agent.select':
      return;
    case 'chat.send': {
      const content = command.payload.content.trim();
      const agent = state.agents.find(item => item.id === command.payload.agentId);
      if (!content || !agent) return;

      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        agentId: agent.id,
        role: 'user',
        content,
        createdAt: new Date().toISOString()
      };
      state.messages.push(userMessage);
      agent.status = 'working';
      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        agentId: agent.id,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString()
      };
      state.messages.push(assistantMessage);
      const coreRun = coreHost.submitUserMessage(agent.id, content);
      await persist();
      launchRun(
        agent,
        assistantMessage,
        content,
        state.messages.filter(message => message.agentId === agent.id && message.id !== userMessage.id && message.id !== assistantMessage.id),
        undefined,
        coreRun.runId
      );
      return;
    }
    case 'run.cancel':
    case 'settings.openApiKey':
    case 'project.initializeMemory':
      return;
  }
}

async function configureApiKey(context: vscode.ExtensionContext): Promise<void> {
  const value = await vscode.window.showInputBox({
    title: 'Agent Canvas: OpenAI API Key',
    prompt: 'Stored securely in VS Code SecretStorage on this machine.',
    password: true,
    ignoreFocusOut: true,
    placeHolder: 'sk-…'
  });
  if (!value?.trim()) return;
  await context.secrets.store('agentCanvas.openaiApiKey', value.trim());
  void vscode.window.showInformationMessage('Agent Canvas OpenAI API key saved securely.');
}

function webviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = crypto.randomBytes(16).toString('base64');
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'main.js'));
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'main.css'));

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>Agent Canvas</title>
</head>
<body>
  <div id="app" class="app-shell">
    <header class="topbar">
      <div>
        <h1>Agent Canvas</h1>
        <p>Project-level multi-agent workspace · Codex subscription by default</p>
      </div>
      <div class="topbar-actions">
        <button id="create-agent" class="primary-button" type="button">+ New agent</button>
      </div>
    </header>
    <main class="workspace">
      <section id="canvas" class="canvas" aria-label="Agent canvas">
        <svg id="connections" class="connections" aria-label="Agent collaboration connections"></svg>
        <div class="empty-state" id="empty-state">
          <strong>Create your first agent</strong>
          <span>Agents keep independent conversations inside this project.</span>
        </div>
      </section>
      <aside class="chat-panel" aria-label="Agent conversation">
        <div id="chat-empty" class="chat-empty">Select an agent to start a direct conversation.</div>
        <div id="chat-content" class="chat-content" hidden>
          <div class="chat-header">
            <button id="close-chat" class="secondary-button close-chat" type="button" aria-label="Back to canvas">← Canvas</button>
            <span id="agent-status" class="node-avatar" aria-hidden="true"></span>
            <div class="chat-title">
              <h2 id="agent-name"></h2>
              <p id="agent-role"></p>
              <p id="run-status" class="run-status" aria-live="polite"></p>
            </div>
            <button id="open-agent-settings" class="icon-button" type="button" aria-label="Configure agent and delegation">⚙ Configure</button>
          </div>
          <div id="collaboration-presence" class="collaboration-presence" hidden></div>
          <section id="current-work" class="current-work" aria-live="polite" hidden>
            <div class="current-work-heading"><strong>Current work</strong><span id="current-work-status"></span></div>
            <select id="current-work-selector" class="current-work-selector" aria-label="Choose delegation"></select>
            <div id="current-work-route" class="current-work-route"></div>
            <div id="current-work-goal" class="work-fields"></div>
            <div id="current-work-result" class="current-work-result"></div>
            <div id="current-work-evidence" class="current-work-evidence"></div>
            <details id="run-history" class="run-history"><summary>Run history <span id="run-history-count"></span></summary><div id="run-history-list"></div></details>
            <div id="review-actions" class="review-actions" hidden>
              <textarea id="revision-feedback" rows="1" placeholder="What needs to change?"></textarea>
              <div><button id="request-revision" class="secondary-button" type="button">Request revision</button><button id="accept-handoff" class="primary-button" type="button">Accept result</button></div>
            </div>
          </section>
          <details class="activity-panel">
            <summary>Verified activity <span id="activity-count"></span></summary>
            <div id="activity-list" class="activity-list"></div>
          </details>
          <aside id="agent-settings" class="agent-settings" aria-label="Agent configuration" hidden>
            <div class="drawer-header">
              <div><strong>Agent controls</strong><p>Configure this agent or start verified collaboration.</p></div>
              <button id="close-agent-settings" class="secondary-button" type="button">Close</button>
            </div>
            <form id="agent-form" class="settings-form">
              <h3>Agent profile</h3>
              <label>Name<input id="agent-name-input" required></label>
              <label>Role<input id="agent-role-input" required></label>
              <label>Instructions<textarea id="agent-instructions-input" rows="3"></textarea></label>
              <button class="secondary-button" type="submit">Save agent</button>
            </form>
            <form id="handoff-form" class="settings-form handoff-form">
              <h3>Delegate work</h3>
              <p class="settings-help">This starts a real tracked Codex run on the target agent. It is not a text-only handoff.</p>
              <label>Hand off to<select id="handoff-target" required></select></label>
              <label>Summary<textarea id="handoff-summary" rows="2" required></textarea></label>
              <label>Requested action<input id="handoff-action" required></label>
              <label>Done when<textarea id="handoff-acceptance" rows="2" required placeholder="Observable acceptance criteria"></textarea></label>
              <button class="primary-button" type="submit">Delegate &amp; start</button>
            </form>
          </aside>
          <div id="messages" class="messages" aria-live="polite"></div>
          <form id="chat-form" class="composer">
            <textarea id="chat-input" rows="3" placeholder="Message this agent…" required></textarea>
            <div class="composer-actions">
              <span id="activity-label" class="activity-label" aria-live="polite"></span>
              <button id="cancel-run" class="stop-button" type="button" hidden aria-label="Stop agent run">■ Stop</button>
              <button id="send-message" class="primary-button" type="submit">Send</button>
            </div>
          </form>
        </div>
      </aside>
    </main>
    <div id="toast" class="toast" role="alert" hidden></div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
