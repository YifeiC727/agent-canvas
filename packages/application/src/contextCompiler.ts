import { ProjectMessage, ProjectProjection, canAgentReadMessage } from '../../domain/src';
import { invariant } from './errors';

export interface CompileContextInput {
  sessionId: string;
  delegationId?: string;
  maxMessages?: number;
}

export interface CompiledContext {
  agentId: string;
  sessionId: string;
  delegationId?: string;
  messages: ProjectMessage[];
}

export class ContextCompiler {
  compile(state: ProjectProjection, input: CompileContextInput): CompiledContext {
    const session = state.sessions[input.sessionId];
    invariant(session?.status === 'open', 'not_found', 'Open Agent Session does not exist.');
    if (input.delegationId) {
      const delegation = state.delegations[input.delegationId];
      invariant(Boolean(delegation), 'not_found', 'Delegation does not exist.');
      invariant(delegation.targetSessionId === session.id, 'permission_denied', 'Delegation is not assigned to this Session.');
    }
    const limit = Math.max(1, Math.min(input.maxMessages ?? 50, 200));
    const messages = Object.values(state.messages)
      .filter(message => canAgentReadMessage(state, message.id, session.agentId, { delegationId: input.delegationId }))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
      .slice(-limit)
      .map(message => structuredClone(message));
    return { agentId: session.agentId, sessionId: session.id, delegationId: input.delegationId, messages };
  }
}
