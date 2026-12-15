import {
  DomainCommand, DomainEventData, DomainEventEnvelope, InformationScope,
  ProjectProjection, canAgentReadMessage, eventData, parseCommand, replay
} from '../../domain/src';
import { AppendResult, EventStore } from './eventStore';
import { ApplicationError, invariant } from './errors';
import { Clock, IdGenerator } from './ports';
import { Scheduler } from './scheduler';

export class Orchestrator {
  constructor(
    private readonly store: EventStore,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly scheduler = new Scheduler({ maxConcurrentProjectRuns: 3 })
  ) {}

  state(projectId: string): ProjectProjection {
    return replay(projectId, this.store.readAll(projectId));
  }

  handle(input: unknown): AppendResult {
    let command: DomainCommand;
    try {
      command = parseCommand(input);
    } catch (error) {
      throw new ApplicationError('invalid_command', error instanceof Error ? error.message : String(error));
    }
    const prior = this.store.resultFor(command.projectId, command.commandId);
    if (prior) return { events: prior, replayedCommand: true };
    const state = this.state(command.projectId);
    const data = this.decide(state, command);
    const baseSequence = state.revision;
    const events = data.map((item, index) => this.envelope(command, item, baseSequence + index + 1));
    return this.store.append(command.projectId, command.commandId, command.expectedProjectRevision, events);
  }

  private envelope(command: DomainCommand, data: DomainEventData, sequence: number): DomainEventEnvelope {
    return {
      protocolVersion: 1,
      eventId: this.ids.next('evt'),
      sequence,
      projectId: command.projectId,
      aggregateId: command.projectId,
      aggregateRevision: sequence,
      correlationId: command.commandId,
      causationId: command.commandId,
      actor: command.actor,
      occurredAt: this.clock.now(),
      type: data.type,
      payload: data.payload
    };
  }

  private decide(state: ProjectProjection, command: DomainCommand): DomainEventData[] {
    switch (command.type) {
      case 'agent.create': {
        invariant(command.actor.type !== 'agent', 'permission_denied', 'Agents cannot create Agent identities.');
        return [eventData({ type: 'AgentCreated', payload: { agentId: this.ids.next('agent'), ...command.payload } })];
      }
      case 'agent.import': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only the migration boundary can import an Agent identity.');
        invariant(!state.agents[command.payload.agentId], 'invalid_transition', 'Imported Agent identity already exists.');
        return [eventData({ type: 'AgentCreated', payload: command.payload })];
      }
      case 'session.open': {
        invariant(Boolean(state.agents[command.payload.agentId]), 'not_found', 'Agent does not exist.');
        return [eventData({ type: 'SessionOpened', payload: { sessionId: this.ids.next('session'), agentId: command.payload.agentId } })];
      }
      case 'message.submit': {
        const session = state.sessions[command.payload.sessionId];
        invariant(session?.status === 'open', 'not_found', 'Open Agent Session does not exist.');
        if (command.actor.type === 'agent') invariant(command.actor.id === session.agentId, 'permission_denied', 'Agent can write only to its own Session.');
        const role = command.actor.type === 'agent' ? 'agent' : command.actor.type === 'system' ? 'system' : 'user';
        const messageId = this.ids.next('msg');
        const events: DomainEventData[] = [eventData({
          type: 'MessageSubmitted',
          payload: { messageId, sessionId: session.id, agentId: session.agentId, role, content: command.payload.content, scope: { type: 'session', agentId: session.agentId } }
        })];
        if (role === 'user') events.push(eventData({
          type: 'RunScheduled', payload: { runId: this.ids.next('run'), sessionId: session.id, agentId: session.agentId, attempt: 1 }
        }));
        return events;
      }
      case 'message.share': {
        invariant(command.actor.type === 'user', 'permission_denied', 'Only the user can broaden message visibility in Phase 1.');
        invariant(Boolean(state.messages[command.payload.messageId]), 'not_found', 'Message does not exist.');
        if (command.payload.scope.type === 'agents') {
          command.payload.scope.agentIds.forEach(id => invariant(Boolean(state.agents[id]), 'not_found', `Agent ${id} does not exist.`));
        }
        return [eventData({ type: 'MessageShared', payload: { messageId: command.payload.messageId, scope: command.payload.scope as InformationScope } })];
      }
      case 'run.start': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only a Runtime adapter may start a scheduled Run.');
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        invariant(run.status === 'scheduled', 'invalid_transition', `Cannot start Run from ${run.status}.`);
        this.scheduler.assertMayStart(state, run.id);
        return [eventData({ type: 'RunStarted', payload: { runId: run.id } })];
      }
      case 'run.cancel': {
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        if (run.status === 'cancellation_requested' || run.status === 'cancelled') return [];
        invariant(run.status === 'scheduled' || run.status === 'running' || run.status === 'waiting_input', 'invalid_transition', `Cannot cancel Run from ${run.status}.`);
        return [eventData({ type: 'RunCancellationRequested', payload: { runId: run.id } })];
      }
      case 'run.cancelAcknowledged': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only the Runtime supervisor may acknowledge cancellation.');
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        if (run.status === 'cancelled') return [];
        invariant(run.status === 'cancellation_requested', 'invalid_transition', `Cannot acknowledge cancellation from ${run.status}.`);
        return [
          eventData({ type: 'RunCancelled', payload: { runId: run.id } }),
          ...(run.delegationId ? [eventData({ type: 'DelegationCancelled', payload: { delegationId: run.delegationId, runId: run.id } })] : [])
        ];
      }
      case 'run.succeed': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only a Runtime adapter may complete a Run.');
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        invariant(!run.delegationId, 'invalid_transition', 'Delegated Runs complete through delegation.resultReady.');
        invariant(run.status === 'running' || run.status === 'cancellation_requested', 'invalid_transition', `Cannot complete Run from ${run.status}.`);
        return [eventData({ type: 'RunSucceeded', payload: { runId: run.id, result: command.payload.result } })];
      }
      case 'run.fail': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only a Runtime adapter may fail a Run.');
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        invariant(run.status === 'running' || run.status === 'waiting_input' || run.status === 'cancellation_requested', 'invalid_transition', `Cannot fail Run from ${run.status}.`);
        return [
          eventData({ type: 'RunFailed', payload: { runId: run.id, error: command.payload.error } }),
          ...(run.delegationId ? [eventData({ type: 'DelegationFailed', payload: { delegationId: run.delegationId, runId: run.id, error: command.payload.error } })] : [])
        ];
      }
      case 'run.interrupt': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only the Runtime supervisor may interrupt a Run.');
        const run = state.runs[command.payload.runId];
        invariant(Boolean(run), 'not_found', 'Run does not exist.');
        if (run.status === 'interrupted') return [];
        invariant(run.status === 'running' || run.status === 'waiting_input' || run.status === 'cancellation_requested', 'invalid_transition', `Cannot interrupt Run from ${run.status}.`);
        return [
          eventData({ type: 'RunInterrupted', payload: { runId: run.id, reason: command.payload.reason } }),
          ...(run.delegationId ? [eventData({ type: 'DelegationInterrupted', payload: { delegationId: run.delegationId, runId: run.id, reason: command.payload.reason } })] : [])
        ];
      }
      case 'delegation.create': {
        const { sourceAgentId, targetAgentId, targetSessionId, goal, acceptanceCriteria, messageRefs } = command.payload;
        invariant(sourceAgentId !== targetAgentId, 'invalid_transition', 'Delegation target must differ from source.');
        invariant(Boolean(state.agents[sourceAgentId]), 'not_found', 'Source Agent does not exist.');
        invariant(Boolean(state.agents[targetAgentId]), 'not_found', 'Target Agent does not exist.');
        invariant(state.sessions[targetSessionId]?.agentId === targetAgentId, 'not_found', 'Target Session does not belong to target Agent.');
        invariant(command.actor.type === 'user', 'permission_denied', 'Agents must propose delegation; only the user can create it directly.');
        messageRefs.forEach(messageId => invariant(canAgentReadMessage(state, messageId, sourceAgentId), 'permission_denied', `Source Agent cannot share message ${messageId}.`));
        const delegationId = this.ids.next('delegation');
        const runId = this.ids.next('run');
        return [
          eventData({ type: 'DelegationCreated', payload: { delegationId, sourceAgentId, targetAgentId, targetSessionId, goal, acceptanceCriteria, messageRefs, runId } }),
          ...messageRefs.map(messageId => eventData({ type: 'MessageShared', payload: { messageId, scope: { type: 'delegation', delegationId } as InformationScope } })),
          eventData({ type: 'RunScheduled', payload: { runId, sessionId: targetSessionId, agentId: targetAgentId, delegationId, attempt: 1 } })
        ];
      }
      case 'delegation.propose': {
        const { sourceAgentId, targetAgentId, targetSessionId, goal, acceptanceCriteria, messageRefs } = command.payload;
        invariant(command.actor.type === 'agent' && command.actor.id === sourceAgentId, 'permission_denied', 'Only the source Agent can propose this delegation.');
        invariant(sourceAgentId !== targetAgentId, 'invalid_transition', 'Delegation target must differ from source.');
        invariant(Boolean(state.agents[sourceAgentId]), 'not_found', 'Source Agent does not exist.');
        invariant(Boolean(state.agents[targetAgentId]), 'not_found', 'Target Agent does not exist.');
        invariant(state.sessions[targetSessionId]?.agentId === targetAgentId, 'not_found', 'Target Session does not belong to target Agent.');
        messageRefs.forEach(messageId => invariant(canAgentReadMessage(state, messageId, sourceAgentId), 'permission_denied', `Source Agent cannot propose message ${messageId}.`));
        return [eventData({
          type: 'DelegationProposed',
          payload: { proposalId: this.ids.next('proposal'), sourceAgentId, targetAgentId, targetSessionId, goal, acceptanceCriteria, messageRefs }
        })];
      }
      case 'delegation.approveProposal': {
        invariant(command.actor.type === 'user', 'permission_denied', 'Only the user can approve a delegation proposal in v1.');
        const proposal = state.delegationProposals[command.payload.proposalId];
        invariant(Boolean(proposal), 'not_found', 'Delegation proposal does not exist.');
        invariant(proposal.status === 'pending', 'invalid_transition', `Cannot approve proposal from ${proposal.status}.`);
        const delegationId = this.ids.next('delegation');
        const runId = this.ids.next('run');
        return [
          eventData({ type: 'DelegationProposalApproved', payload: { proposalId: proposal.id, delegationId } }),
          eventData({ type: 'DelegationCreated', payload: {
            delegationId, sourceAgentId: proposal.sourceAgentId, targetAgentId: proposal.targetAgentId,
            targetSessionId: proposal.targetSessionId, goal: proposal.goal, acceptanceCriteria: proposal.acceptanceCriteria,
            messageRefs: proposal.messageRefs, runId
          } }),
          ...proposal.messageRefs.map(messageId => eventData({ type: 'MessageShared', payload: { messageId, scope: { type: 'delegation', delegationId } as InformationScope } })),
          eventData({ type: 'RunScheduled', payload: { runId, sessionId: proposal.targetSessionId, agentId: proposal.targetAgentId, delegationId, attempt: 1 } })
        ];
      }
      case 'delegation.rejectProposal': {
        invariant(command.actor.type === 'user', 'permission_denied', 'Only the user can reject a delegation proposal in v1.');
        const proposal = state.delegationProposals[command.payload.proposalId];
        invariant(Boolean(proposal), 'not_found', 'Delegation proposal does not exist.');
        invariant(proposal.status === 'pending', 'invalid_transition', `Cannot reject proposal from ${proposal.status}.`);
        return [eventData({ type: 'DelegationProposalRejected', payload: { proposalId: proposal.id, reason: command.payload.reason } })];
      }
      case 'delegation.askQuestion': {
        const delegation = state.delegations[command.payload.delegationId];
        const run = state.runs[command.payload.runId];
        invariant(Boolean(delegation && run), 'not_found', 'Delegation or Run does not exist.');
        invariant(run.delegationId === delegation.id, 'invalid_transition', 'Run does not belong to Delegation.');
        invariant(run.status === 'running', 'invalid_transition', `Cannot ask a question from Run status ${run.status}.`);
        invariant(command.actor.type === 'agent' && command.actor.id === delegation.targetAgentId, 'permission_denied', 'Only the target Agent can ask a Delegation question.');
        const questionId = this.ids.next('question');
        return [
          eventData({ type: 'DelegationQuestionAsked', payload: {
            questionId, delegationId: delegation.id, runId: run.id,
            askedByAgentId: delegation.targetAgentId, question: command.payload.question
          } }),
          eventData({ type: 'RunWaitingForInput', payload: { runId: run.id, questionId } })
        ];
      }
      case 'delegation.answerQuestion': {
        const question = state.delegationQuestions[command.payload.questionId];
        invariant(Boolean(question), 'not_found', 'Delegation question does not exist.');
        invariant(question.status === 'open', 'invalid_transition', 'Delegation question is already answered.');
        const delegation = state.delegations[question.delegationId];
        invariant(Boolean(delegation), 'not_found', 'Delegation does not exist.');
        invariant(command.actor.type === 'user' || (command.actor.type === 'agent' && command.actor.id === delegation.sourceAgentId), 'permission_denied', 'Only the user or source Agent can answer this question.');
        const run = state.runs[question.runId];
        invariant(run?.status === 'waiting_input', 'invalid_transition', 'Question Run is not waiting for input.');
        return [eventData({ type: 'DelegationQuestionAnswered', payload: { questionId: question.id, answer: command.payload.answer, answeredBy: command.actor } })];
      }
      case 'run.inputAcknowledged': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only a Runtime adapter may acknowledge delivered input.');
        const run = state.runs[command.payload.runId];
        const question = state.delegationQuestions[command.payload.questionId];
        invariant(Boolean(run && question), 'not_found', 'Run or Delegation question does not exist.');
        invariant(question.runId === run.id, 'invalid_transition', 'Question does not belong to Run.');
        invariant(question.status === 'answered', 'invalid_transition', 'Runtime cannot acknowledge an unanswered question.');
        invariant(run.status === 'waiting_input', 'invalid_transition', `Cannot resume Run from ${run.status}.`);
        return [eventData({ type: 'RunResumed', payload: { runId: run.id, questionId: question.id } })];
      }
      case 'delegation.resultReady': {
        invariant(command.actor.type === 'system', 'permission_denied', 'Only a Runtime adapter may submit a Run result.');
        const delegation = state.delegations[command.payload.delegationId];
        const run = state.runs[command.payload.runId];
        invariant(Boolean(delegation && run), 'not_found', 'Delegation or Run does not exist.');
        invariant(run.delegationId === delegation.id, 'invalid_transition', 'Run does not belong to Delegation.');
        invariant(run.status === 'running' || run.status === 'cancellation_requested', 'invalid_transition', `Cannot complete Run from ${run.status}.`);
        invariant(delegation.status === 'running' || delegation.status === 'revision_requested', 'invalid_transition', `Cannot produce result from ${delegation.status}.`);
        return [
          eventData({ type: 'RunSucceeded', payload: { runId: run.id, result: command.payload.result } }),
          eventData({ type: 'DelegationResultReady', payload: { delegationId: delegation.id, runId: run.id, result: command.payload.result } })
        ];
      }
      case 'delegation.requestRevision': {
        const delegation = state.delegations[command.payload.delegationId];
        invariant(Boolean(delegation), 'not_found', 'Delegation does not exist.');
        invariant(delegation.status === 'result_ready', 'invalid_transition', `Cannot request revision from ${delegation.status}.`);
        invariant(command.actor.type === 'user' || (command.actor.type === 'agent' && command.actor.id === delegation.sourceAgentId), 'permission_denied', 'Actor cannot request this revision.');
        const runId = this.ids.next('run');
        const attempt = delegation.runIds.length + 1;
        return [
          eventData({ type: 'DelegationRevisionRequested', payload: { delegationId: delegation.id, feedback: command.payload.feedback, runId, attempt } }),
          eventData({ type: 'RunScheduled', payload: { runId, sessionId: delegation.targetSessionId, agentId: delegation.targetAgentId, delegationId: delegation.id, attempt } })
        ];
      }
      case 'delegation.accept': {
        const delegation = state.delegations[command.payload.delegationId];
        invariant(Boolean(delegation), 'not_found', 'Delegation does not exist.');
        invariant(delegation.status === 'result_ready', 'invalid_transition', `Cannot accept Delegation from ${delegation.status}.`);
        invariant(command.actor.type === 'user' || (command.actor.type === 'agent' && command.actor.id === delegation.sourceAgentId), 'permission_denied', 'Actor cannot accept this Delegation.');
        return [eventData({ type: 'DelegationAccepted', payload: { delegationId: delegation.id } })];
      }
    }
  }
}
