import * as crypto from 'crypto';
import { EventStore, InMemoryEventStore, Orchestrator } from '../packages/application/src';
import { CoreProjectViewV1, CoreViewProjector } from '../packages/presentation/src';
import { ProjectProjection } from '../packages/domain/src';

interface LegacyAgentSeed { id: string; name: string; role: string }

export class CoreHost {
  private readonly orchestrator: Orchestrator;
  private readonly projector = new CoreViewProjector();
  private readonly externalToInternalAgent = new Map<string, string>();
  private readonly internalToExternalAgent = new Map<string, string>();
  private readonly sessions = new Map<string, string>();

  constructor(readonly projectId: string, store: EventStore = new InMemoryEventStore()) {
    this.orchestrator = new Orchestrator(
      store,
      { now: () => new Date().toISOString() },
      { next: (prefix: string) => `${prefix}_${crypto.randomUUID()}` }
    );
    const state = this.orchestrator.state(projectId);
    Object.values(state.agents).forEach(agent => {
      this.externalToInternalAgent.set(agent.id, agent.id);
      this.internalToExternalAgent.set(agent.id, agent.id);
      const session = Object.values(state.sessions).find(item => item.agentId === agent.id && item.status === 'open');
      if (session) this.sessions.set(agent.id, session.id);
    });
  }

  hydrateAgents(agents: LegacyAgentSeed[]): void {
    for (const agent of agents) {
      if (!this.externalToInternalAgent.has(agent.id)) this.registerAgent(agent.id, agent.name, agent.role);
    }
  }

  createAgent(name: string, role: string): { agentId: string; sessionId: string } {
    const created = this.command('agent.create', { name, role });
    const agentId = (created.events[0].payload as { agentId: string }).agentId;
    this.externalToInternalAgent.set(agentId, agentId);
    this.internalToExternalAgent.set(agentId, agentId);
    const sessionId = this.openSession(agentId);
    return { agentId, sessionId };
  }

  submitUserMessage(agentId: string, content: string): { runId: string } {
    const internalAgentId = this.internalAgent(agentId);
    const sessionId = this.sessions.get(agentId);
    if (!sessionId) throw new Error(`Core Session is missing for Agent ${agentId}.`);
    const result = this.command('message.submit', { sessionId, content });
    const scheduled = result.events.find(event => event.type === 'RunScheduled');
    if (!scheduled) throw new Error('Core did not schedule a Run for the user message.');
    const runId = (scheduled.payload as { runId: string }).runId;
    const run = this.orchestrator.state(this.projectId).runs[runId];
    if (run.agentId !== internalAgentId) throw new Error('Core scheduled the Run for the wrong Agent.');
    return { runId };
  }

  startRun(runId: string): void { this.systemCommand('run.start', { runId }); }
  succeedRun(runId: string, result: string): void { this.systemCommand('run.succeed', { runId, result }); }
  failRun(runId: string, error: string): void { this.systemCommand('run.fail', { runId, error }); }
  interruptRun(runId: string, reason: string): void { this.systemCommand('run.interrupt', { runId, reason }); }
  requestCancel(runId: string): void { this.command('run.cancel', { runId }); }
  acknowledgeCancel(runId: string): void { this.systemCommand('run.cancelAcknowledged', { runId }); }

  recordAgentMessage(agentId: string, content: string): void {
    const sessionId = this.sessions.get(agentId);
    if (!sessionId) throw new Error(`Core Session is missing for Agent ${agentId}.`);
    this.command('message.submit', { sessionId, content }, { type: 'agent', id: this.internalAgent(agentId) });
  }

  view(): CoreProjectViewV1 {
    const view = this.projector.project(this.orchestrator.state(this.projectId));
    const external = (id: string) => this.internalToExternalAgent.get(id) ?? id;
    return {
      ...view,
      agents: view.agents.map(agent => ({ ...agent, id: external(agent.id) })),
      runs: view.runs.map(run => ({ ...run, agentId: external(run.agentId) })),
      delegations: view.delegations.map(item => ({
        ...item, sourceAgentId: external(item.sourceAgentId), targetAgentId: external(item.targetAgentId)
      })),
      edges: view.edges.map(edge => ({
        ...edge, sourceAgentId: external(edge.sourceAgentId), targetAgentId: external(edge.targetAgentId)
      }))
    };
  }

  projection(): ProjectProjection {
    return this.orchestrator.state(this.projectId);
  }

  private registerAgent(externalId: string, name: string, role: string): void {
    this.command('agent.import', { agentId: externalId, name, role }, { type: 'system', id: 'legacy-migration' });
    this.externalToInternalAgent.set(externalId, externalId);
    this.internalToExternalAgent.set(externalId, externalId);
    this.openSession(externalId);
  }

  private openSession(externalAgentId: string): string {
    const result = this.command('session.open', { agentId: this.internalAgent(externalAgentId) });
    const sessionId = (result.events[0].payload as { sessionId: string }).sessionId;
    this.sessions.set(externalAgentId, sessionId);
    return sessionId;
  }

  private internalAgent(externalId: string): string {
    const id = this.externalToInternalAgent.get(externalId);
    if (!id) throw new Error(`Agent ${externalId} is not registered in Core.`);
    return id;
  }

  private systemCommand(type: string, payload: unknown) {
    return this.command(type, payload, { type: 'system', id: 'extension-runtime' });
  }

  private command(type: string, payload: unknown, actor: { type: 'user' | 'agent' | 'system'; id: string } = { type: 'user', id: 'local-user' }) {
    return this.orchestrator.handle({
      protocolVersion: 1,
      commandId: `cmd_${crypto.randomUUID()}`,
      projectId: this.projectId,
      issuedAt: new Date().toISOString(),
      actor,
      type,
      payload
    });
  }
}
