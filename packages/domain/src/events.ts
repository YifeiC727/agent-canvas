import { Actor, InformationScope } from './model';

export type DomainEventData =
  | { type: 'AgentCreated'; payload: { agentId: string; name: string; role: string } }
  | { type: 'SessionOpened'; payload: { sessionId: string; agentId: string } }
  | { type: 'MessageSubmitted'; payload: { messageId: string; sessionId: string; agentId: string; role: 'user' | 'agent' | 'system'; content: string; scope: InformationScope } }
  | { type: 'MessageShared'; payload: { messageId: string; scope: InformationScope } }
  | { type: 'RunScheduled'; payload: { runId: string; sessionId: string; agentId: string; delegationId?: string; attempt: number } }
  | { type: 'RunStarted'; payload: { runId: string } }
  | { type: 'RunWaitingForInput'; payload: { runId: string; questionId: string } }
  | { type: 'RunResumed'; payload: { runId: string; questionId: string } }
  | { type: 'RunCancellationRequested'; payload: { runId: string } }
  | { type: 'RunCancelled'; payload: { runId: string } }
  | { type: 'RunSucceeded'; payload: { runId: string; result: string } }
  | { type: 'RunFailed'; payload: { runId: string; error: string } }
  | { type: 'RunInterrupted'; payload: { runId: string; reason: string } }
  | { type: 'DelegationProposed'; payload: { proposalId: string; sourceAgentId: string; targetAgentId: string; targetSessionId: string; goal: string; acceptanceCriteria: string; messageRefs: string[] } }
  | { type: 'DelegationProposalApproved'; payload: { proposalId: string; delegationId: string } }
  | { type: 'DelegationProposalRejected'; payload: { proposalId: string; reason: string } }
  | { type: 'DelegationQuestionAsked'; payload: { questionId: string; delegationId: string; runId: string; askedByAgentId: string; question: string } }
  | { type: 'DelegationQuestionAnswered'; payload: { questionId: string; answer: string; answeredBy: Actor } }
  | { type: 'DelegationCreated'; payload: { delegationId: string; sourceAgentId: string; targetAgentId: string; targetSessionId: string; goal: string; acceptanceCriteria: string; messageRefs: string[]; runId: string } }
  | { type: 'DelegationResultReady'; payload: { delegationId: string; runId: string; result: string } }
  | { type: 'DelegationRevisionRequested'; payload: { delegationId: string; feedback: string; runId: string; attempt: number } }
  | { type: 'DelegationAccepted'; payload: { delegationId: string } }
  | { type: 'DelegationFailed'; payload: { delegationId: string; runId: string; error: string } }
  | { type: 'DelegationCancelled'; payload: { delegationId: string; runId: string } }
  | { type: 'DelegationInterrupted'; payload: { delegationId: string; runId: string; reason: string } };

export type DomainEventType = DomainEventData['type'];

export interface DomainEventEnvelope {
  protocolVersion: 1;
  eventId: string;
  sequence: number;
  projectId: string;
  aggregateId: string;
  aggregateRevision: number;
  correlationId: string;
  causationId: string;
  actor: Actor;
  occurredAt: string;
  type: DomainEventType;
  payload: DomainEventData['payload'];
}

export function eventData<T extends DomainEventData>(value: T): T {
  return value;
}
