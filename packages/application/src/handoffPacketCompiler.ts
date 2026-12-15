import { ProjectProjection, canAgentReadMessage } from '../../domain/src';
import { invariant } from './errors';

export interface HandoffPacket {
  delegationId: string;
  sourceAgentId: string;
  targetAgentId: string;
  goal: string;
  acceptanceCriteria: string;
  references: Array<{ messageId: string; role: 'user' | 'agent' | 'system'; content: string }>;
  questions: Array<{ questionId: string; question: string; answer?: string }>;
}

export class HandoffPacketCompiler {
  compile(state: ProjectProjection, delegationId: string): HandoffPacket {
    const delegation = state.delegations[delegationId];
    invariant(Boolean(delegation), 'not_found', 'Delegation does not exist.');
    const references = delegation.messageRefs.map(messageId => {
      invariant(canAgentReadMessage(state, messageId, delegation.targetAgentId, { delegationId }), 'permission_denied', `Target Agent cannot read reference ${messageId}.`);
      const message = state.messages[messageId];
      invariant(Boolean(message), 'not_found', `Delegation reference ${messageId} does not exist.`);
      return { messageId, role: message.role, content: message.content };
    });
    const questions = Object.values(state.delegationQuestions)
      .filter(question => question.delegationId === delegationId)
      .sort((left, right) => left.askedAt.localeCompare(right.askedAt) || left.id.localeCompare(right.id))
      .map(question => ({ questionId: question.id, question: question.question, ...(question.answer ? { answer: question.answer } : {}) }));
    return {
      delegationId: delegation.id,
      sourceAgentId: delegation.sourceAgentId,
      targetAgentId: delegation.targetAgentId,
      goal: delegation.goal,
      acceptanceCriteria: delegation.acceptanceCriteria,
      references,
      questions
    };
  }
}
