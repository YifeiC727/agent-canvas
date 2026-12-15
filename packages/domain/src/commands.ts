import { z } from 'zod';
import { Actor } from './model';

const actorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), id: z.string().min(1) }),
  z.object({ type: z.literal('agent'), id: z.string().min(1) }),
  z.object({ type: z.literal('system'), id: z.string().min(1) })
]);

const base = {
  protocolVersion: z.literal(1),
  commandId: z.string().min(1),
  projectId: z.string().min(1),
  expectedProjectRevision: z.number().int().nonnegative().optional(),
  issuedAt: z.string().datetime(),
  actor: actorSchema
};

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('agent.create'), payload: z.object({ name: z.string().trim().min(1).max(120), role: z.string().trim().min(1).max(240) }) }),
  z.object({ ...base, type: z.literal('agent.import'), payload: z.object({ agentId: z.string().min(1), name: z.string().trim().min(1).max(120), role: z.string().trim().min(1).max(240) }) }),
  z.object({ ...base, type: z.literal('session.open'), payload: z.object({ agentId: z.string().min(1) }) }),
  z.object({ ...base, type: z.literal('message.submit'), payload: z.object({ sessionId: z.string().min(1), content: z.string().trim().min(1).max(100_000) }) }),
  z.object({ ...base, type: z.literal('message.share'), payload: z.object({ messageId: z.string().min(1), scope: z.discriminatedUnion('type', [
    z.object({ type: z.literal('project') }),
    z.object({ type: z.literal('agents'), agentIds: z.array(z.string().min(1)).min(1) })
  ]) }) }),
  z.object({ ...base, type: z.literal('run.start'), payload: z.object({ runId: z.string().min(1) }) }),
  z.object({ ...base, type: z.literal('run.cancel'), payload: z.object({ runId: z.string().min(1) }) }),
  z.object({ ...base, type: z.literal('run.cancelAcknowledged'), payload: z.object({ runId: z.string().min(1) }) }),
  z.object({ ...base, type: z.literal('run.succeed'), payload: z.object({ runId: z.string().min(1), result: z.string().trim().min(1).max(200_000) }) }),
  z.object({ ...base, type: z.literal('run.fail'), payload: z.object({ runId: z.string().min(1), error: z.string().trim().min(1).max(20_000) }) }),
  z.object({ ...base, type: z.literal('run.interrupt'), payload: z.object({ runId: z.string().min(1), reason: z.string().trim().min(1).max(20_000) }) }),
  z.object({ ...base, type: z.literal('run.inputAcknowledged'), payload: z.object({
    runId: z.string().min(1), questionId: z.string().min(1)
  }) }),
  z.object({ ...base, type: z.literal('delegation.create'), payload: z.object({
    sourceAgentId: z.string().min(1), targetAgentId: z.string().min(1), targetSessionId: z.string().min(1),
    goal: z.string().trim().min(1).max(10_000), acceptanceCriteria: z.string().trim().min(1).max(10_000),
    messageRefs: z.array(z.string().min(1)).max(100).default([])
  }) }),
  z.object({ ...base, type: z.literal('delegation.propose'), payload: z.object({
    sourceAgentId: z.string().min(1), targetAgentId: z.string().min(1), targetSessionId: z.string().min(1),
    goal: z.string().trim().min(1).max(10_000), acceptanceCriteria: z.string().trim().min(1).max(10_000),
    messageRefs: z.array(z.string().min(1)).max(100).default([])
  }) }),
  z.object({ ...base, type: z.literal('delegation.approveProposal'), payload: z.object({ proposalId: z.string().min(1) }) }),
  z.object({ ...base, type: z.literal('delegation.rejectProposal'), payload: z.object({ proposalId: z.string().min(1), reason: z.string().trim().min(1).max(10_000) }) }),
  z.object({ ...base, type: z.literal('delegation.askQuestion'), payload: z.object({
    delegationId: z.string().min(1), runId: z.string().min(1), question: z.string().trim().min(1).max(20_000)
  }) }),
  z.object({ ...base, type: z.literal('delegation.answerQuestion'), payload: z.object({
    questionId: z.string().min(1), answer: z.string().trim().min(1).max(50_000)
  }) }),
  z.object({ ...base, type: z.literal('delegation.resultReady'), payload: z.object({ delegationId: z.string().min(1), runId: z.string().min(1), result: z.string().trim().min(1).max(200_000) }) }),
  z.object({ ...base, type: z.literal('delegation.requestRevision'), payload: z.object({ delegationId: z.string().min(1), feedback: z.string().trim().min(1).max(20_000) }) }),
  z.object({ ...base, type: z.literal('delegation.accept'), payload: z.object({ delegationId: z.string().min(1) }) })
]);

export type DomainCommand = z.infer<typeof commandSchema>;
export type CommandActor = Actor;

export function parseCommand(value: unknown): DomainCommand {
  return commandSchema.parse(value);
}
