export type Actor =
  | { type: 'user'; id: string }
  | { type: 'agent'; id: string }
  | { type: 'system'; id: string };

export type InformationScope =
  | { type: 'session'; agentId: string }
  | { type: 'delegation'; delegationId: string }
  | { type: 'agents'; agentIds: string[] }
  | { type: 'project' };

export interface AgentDefinition {
  id: string;
  name: string;
  role: string;
}

export interface AgentSession {
  id: string;
  agentId: string;
  status: 'open' | 'closed';
}

export interface ProjectMessage {
  id: string;
  sessionId: string;
  agentId: string;
  role: 'user' | 'agent' | 'system';
  content: string;
  createdAt: string;
  scopes: InformationScope[];
}

export interface AgentRun {
  id: string;
  sessionId: string;
  agentId: string;
  delegationId?: string;
  status: 'scheduled' | 'running' | 'waiting_input' | 'succeeded' | 'failed' | 'cancellation_requested' | 'cancelled' | 'interrupted';
  attempt: number;
  result?: string;
  error?: string;
}

export interface Delegation {
  id: string;
  sourceAgentId: string;
  targetAgentId: string;
  targetSessionId: string;
  goal: string;
  acceptanceCriteria: string;
  messageRefs: string[];
  status: 'running' | 'result_ready' | 'revision_requested' | 'accepted' | 'failed' | 'cancelled' | 'interrupted';
  revision: number;
  runIds: string[];
  result?: string;
}

export interface DelegationProposal {
  id: string;
  sourceAgentId: string;
  targetAgentId: string;
  targetSessionId: string;
  goal: string;
  acceptanceCriteria: string;
  messageRefs: string[];
  status: 'pending' | 'approved' | 'rejected';
  delegationId?: string;
}

export interface DelegationQuestion {
  id: string;
  delegationId: string;
  runId: string;
  askedByAgentId: string;
  question: string;
  askedAt: string;
  status: 'open' | 'answered';
  answer?: string;
  answeredAt?: string;
  answeredBy?: Actor;
}

export interface ProjectProjection {
  projectId: string;
  revision: number;
  agents: Record<string, AgentDefinition>;
  sessions: Record<string, AgentSession>;
  messages: Record<string, ProjectMessage>;
  runs: Record<string, AgentRun>;
  delegations: Record<string, Delegation>;
  delegationProposals: Record<string, DelegationProposal>;
  delegationQuestions: Record<string, DelegationQuestion>;
}

export function emptyProject(projectId: string): ProjectProjection {
  return { projectId, revision: 0, agents: {}, sessions: {}, messages: {}, runs: {}, delegations: {}, delegationProposals: {}, delegationQuestions: {} };
}

export function canAgentReadMessage(state: ProjectProjection, messageId: string, agentId: string, context?: { delegationId?: string }): boolean {
  const message = state.messages[messageId];
  if (!message) return false;
  return message.scopes.some(scope => {
    if (scope.type === 'project') return true;
    if (scope.type === 'session') return scope.agentId === agentId;
    if (scope.type === 'agents') return scope.agentIds.includes(agentId);
    if (context?.delegationId !== scope.delegationId) return false;
    const delegation = state.delegations[scope.delegationId];
    return Boolean(delegation && (delegation.sourceAgentId === agentId || delegation.targetAgentId === agentId));
  });
}
