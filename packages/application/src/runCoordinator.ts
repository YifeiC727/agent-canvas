import { Orchestrator } from './orchestrator';
import { Clock, IdGenerator } from './ports';
import { ContextCompiler } from './contextCompiler';
import { RuntimeAdapter, RuntimeEvent } from './runtime';
import { ApplicationError } from './errors';
import { Scheduler } from './scheduler';
import { HandoffPacketCompiler } from './handoffPacketCompiler';
import { AppendResult } from './eventStore';

export class RunCoordinator {
  constructor(
    private readonly orchestrator: Orchestrator,
    private readonly runtime: RuntimeAdapter,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly contextCompiler = new ContextCompiler(),
    private readonly scheduler = new Scheduler({ maxConcurrentProjectRuns: 3 }),
    private readonly handoffPacketCompiler = new HandoffPacketCompiler()
  ) {}

  async pump(projectId: string): Promise<void> {
    while (true) {
      const batch: Promise<void>[] = [];
      while (true) {
        const candidate = this.scheduler.nextStartable(this.orchestrator.state(projectId));
        if (!candidate) break;
        batch.push(this.execute(projectId, candidate.id));
      }
      if (batch.length === 0) return;
      const results = await Promise.allSettled(batch);
      const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
  }

  async execute(projectId: string, runId: string): Promise<void> {
    let state = this.orchestrator.state(projectId);
    const run = state.runs[runId];
    if (!run) throw new ApplicationError('not_found', 'Run does not exist.');
    const context = this.contextCompiler.compile(state, { sessionId: run.sessionId, delegationId: run.delegationId });

    this.systemCommand(projectId, 'run.start', { runId });
    const runtimeMessages = context.messages
      .filter(message => !run.delegationId || !state.delegations[run.delegationId].messageRefs.includes(message.id))
      .map(message => ({ role: message.role, content: message.content }));
    if (run.delegationId) {
      runtimeMessages.unshift({ role: 'system', content: `HANDOFF_PACKET_V1\n${JSON.stringify(this.handoffPacketCompiler.compile(state, run.delegationId))}` });
    }
    const paused = await this.consume(projectId, run.id, run.delegationId, this.runtime.execute({
      runId: run.id,
      sessionId: run.sessionId,
      agentId: run.agentId,
      delegationId: run.delegationId,
      messages: runtimeMessages
    }));
    if (paused) return;

    state = this.orchestrator.state(projectId);
    if (!this.isTerminal(state.runs[runId]?.status)) {
      this.systemCommand(projectId, 'run.interrupt', { runId, reason: 'Runtime event stream ended without a terminal event.' });
    }
  }

  async cancel(projectId: string, runId: string): Promise<void> {
    this.userCommand(projectId, 'run.cancel', { runId });
    await this.runtime.cancel(runId);
  }

  async answerQuestion(
    projectId: string,
    questionId: string,
    answer: string,
    actor: { type: 'user' | 'agent'; id: string } = { type: 'user', id: 'local-user' }
  ): Promise<void> {
    this.command(projectId, 'delegation.answerQuestion', { questionId, answer }, actor);
    const question = this.orchestrator.state(projectId).delegationQuestions[questionId];
    try {
      const stream = await this.runtime.provideInput({ runId: question.runId, questionId, answer });
      this.systemCommand(projectId, 'run.inputAcknowledged', { runId: question.runId, questionId });
      const paused = await this.consume(projectId, question.runId, question.delegationId, stream);
      if (paused) return;
      const state = this.orchestrator.state(projectId);
      if (!this.isTerminal(state.runs[question.runId]?.status)) {
        this.systemCommand(projectId, 'run.interrupt', { runId: question.runId, reason: 'Runtime event stream ended without a terminal event.' });
      }
    } catch (error) {
      const state = this.orchestrator.state(projectId);
      if (!this.isTerminal(state.runs[question.runId]?.status)) {
        this.systemCommand(projectId, 'run.interrupt', {
          runId: question.runId,
          reason: `Runtime could not accept the answer: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
  }

  private async consume(
    projectId: string,
    runId: string,
    delegationId: string | undefined,
    stream: AsyncIterable<RuntimeEvent>
  ): Promise<boolean> {
    for await (const event of stream) {
      const state = this.orchestrator.state(projectId);
      if (this.isTerminal(state.runs[runId]?.status)) return false;
      if (event.type === 'question') {
        if (!delegationId) {
          this.systemCommand(projectId, 'run.interrupt', { runId, reason: 'Direct Runs cannot request Delegation input in protocol v1.' });
          return false;
        }
        const delegation = state.delegations[delegationId];
        this.agentCommand(projectId, delegation.targetAgentId, 'delegation.askQuestion', {
          delegationId, runId, question: event.question
        });
        return true;
      }
      this.applyRuntimeEvent(projectId, runId, delegationId, event);
    }
    return false;
  }

  private applyRuntimeEvent(projectId: string, runId: string, delegationId: string | undefined, event: RuntimeEvent): void {
    switch (event.type) {
      case 'completed':
        this.systemCommand(projectId, delegationId ? 'delegation.resultReady' : 'run.succeed', delegationId
          ? { delegationId, runId, result: event.result }
          : { runId, result: event.result });
        return;
      case 'failed':
        this.systemCommand(projectId, 'run.fail', { runId, error: event.error });
        return;
      case 'cancelled':
        this.systemCommand(projectId, 'run.cancelAcknowledged', { runId });
        return;
      case 'disconnected':
        this.systemCommand(projectId, 'run.interrupt', { runId, reason: event.reason });
    }
  }

  private systemCommand(projectId: string, type: string, payload: unknown): void {
    this.command(projectId, type, payload, { type: 'system', id: this.runtime.id });
  }

  private userCommand(projectId: string, type: string, payload: unknown): void {
    this.command(projectId, type, payload, { type: 'user', id: 'local-user' });
  }

  private agentCommand(projectId: string, agentId: string, type: string, payload: unknown): AppendResult {
    return this.command(projectId, type, payload, { type: 'agent', id: agentId });
  }

  private command(projectId: string, type: string, payload: unknown, actor: { type: 'system' | 'user' | 'agent'; id: string }): AppendResult {
    return this.orchestrator.handle({
      protocolVersion: 1,
      commandId: this.ids.next('cmd'),
      projectId,
      issuedAt: this.clock.now(),
      actor,
      type,
      payload
    });
  }

  private isTerminal(status: string | undefined): boolean {
    return status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'interrupted';
  }
}
