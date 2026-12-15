import { DomainEventEnvelope } from './events';
import { ProjectProjection, emptyProject } from './model';

export function applyEvent(state: ProjectProjection, event: DomainEventEnvelope): ProjectProjection {
  const next = structuredClone(state);
  const payload = event.payload as any;
  switch (event.type) {
    case 'AgentCreated':
      next.agents[payload.agentId] = { id: payload.agentId, name: payload.name, role: payload.role };
      break;
    case 'SessionOpened':
      next.sessions[payload.sessionId] = { id: payload.sessionId, agentId: payload.agentId, status: 'open' };
      break;
    case 'MessageSubmitted':
      next.messages[payload.messageId] = {
        id: payload.messageId, sessionId: payload.sessionId, agentId: payload.agentId, role: payload.role,
        content: payload.content, createdAt: event.occurredAt, scopes: [payload.scope]
      };
      break;
    case 'MessageShared': {
      const message = next.messages[payload.messageId];
      if (message && !message.scopes.some(scope => JSON.stringify(scope) === JSON.stringify(payload.scope))) message.scopes.push(payload.scope);
      break;
    }
    case 'RunScheduled':
      next.runs[payload.runId] = {
        id: payload.runId, sessionId: payload.sessionId, agentId: payload.agentId,
        delegationId: payload.delegationId, status: 'scheduled', attempt: payload.attempt
      };
      break;
    case 'RunStarted':
      next.runs[payload.runId].status = 'running';
      break;
    case 'RunWaitingForInput':
      next.runs[payload.runId].status = 'waiting_input';
      break;
    case 'RunResumed':
      next.runs[payload.runId].status = 'running';
      break;
    case 'RunCancellationRequested':
      next.runs[payload.runId].status = 'cancellation_requested';
      break;
    case 'RunCancelled':
      next.runs[payload.runId].status = 'cancelled';
      break;
    case 'RunSucceeded':
      next.runs[payload.runId].status = 'succeeded';
      next.runs[payload.runId].result = payload.result;
      break;
    case 'RunFailed':
      next.runs[payload.runId].status = 'failed';
      next.runs[payload.runId].error = payload.error;
      break;
    case 'RunInterrupted':
      next.runs[payload.runId].status = 'interrupted';
      next.runs[payload.runId].error = payload.reason;
      break;
    case 'DelegationProposed':
      next.delegationProposals[payload.proposalId] = {
        id: payload.proposalId, sourceAgentId: payload.sourceAgentId, targetAgentId: payload.targetAgentId,
        targetSessionId: payload.targetSessionId, goal: payload.goal, acceptanceCriteria: payload.acceptanceCriteria,
        messageRefs: payload.messageRefs, status: 'pending'
      };
      break;
    case 'DelegationProposalApproved':
      next.delegationProposals[payload.proposalId].status = 'approved';
      next.delegationProposals[payload.proposalId].delegationId = payload.delegationId;
      break;
    case 'DelegationProposalRejected':
      next.delegationProposals[payload.proposalId].status = 'rejected';
      break;
    case 'DelegationQuestionAsked':
      next.delegationQuestions[payload.questionId] = {
        id: payload.questionId, delegationId: payload.delegationId, runId: payload.runId,
        askedByAgentId: payload.askedByAgentId, question: payload.question, askedAt: event.occurredAt, status: 'open'
      };
      break;
    case 'DelegationQuestionAnswered':
      next.delegationQuestions[payload.questionId].status = 'answered';
      next.delegationQuestions[payload.questionId].answer = payload.answer;
      next.delegationQuestions[payload.questionId].answeredAt = event.occurredAt;
      next.delegationQuestions[payload.questionId].answeredBy = payload.answeredBy;
      break;
    case 'DelegationCreated':
      next.delegations[payload.delegationId] = {
        id: payload.delegationId, sourceAgentId: payload.sourceAgentId, targetAgentId: payload.targetAgentId,
        targetSessionId: payload.targetSessionId, goal: payload.goal, acceptanceCriteria: payload.acceptanceCriteria,
        messageRefs: payload.messageRefs, status: 'running', revision: 0, runIds: [payload.runId]
      };
      break;
    case 'DelegationResultReady':
      next.delegations[payload.delegationId].status = 'result_ready';
      next.delegations[payload.delegationId].result = payload.result;
      break;
    case 'DelegationRevisionRequested':
      next.delegations[payload.delegationId].status = 'revision_requested';
      next.delegations[payload.delegationId].revision += 1;
      next.delegations[payload.delegationId].runIds.push(payload.runId);
      break;
    case 'DelegationAccepted':
      next.delegations[payload.delegationId].status = 'accepted';
      break;
    case 'DelegationFailed':
      next.delegations[payload.delegationId].status = 'failed';
      break;
    case 'DelegationCancelled':
      next.delegations[payload.delegationId].status = 'cancelled';
      break;
    case 'DelegationInterrupted':
      next.delegations[payload.delegationId].status = 'interrupted';
      break;
  }
  next.revision = event.sequence;
  return next;
}

export function replay(projectId: string, events: DomainEventEnvelope[]): ProjectProjection {
  const seen = new Set<string>();
  return events.reduce((state, event) => {
    if (seen.has(event.eventId)) return state;
    seen.add(event.eventId);
    return applyEvent(state, event);
  }, emptyProject(projectId));
}
