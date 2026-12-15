import { ProjectProjection } from '../../domain/src';

export type AgentViewStatus = 'idle' | 'queued' | 'working' | 'waiting_input' | 'stopping' | 'review' | 'error';

export interface CoreProjectViewV1 {
  schemaVersion: 1;
  projectId: string;
  revision: number;
  agents: Array<{ id: string; name: string; role: string; status: AgentViewStatus; activeRunId?: string }>;
  runs: Array<{ id: string; agentId: string; delegationId?: string; status: string; attempt: number; result?: string; error?: string }>;
  delegations: Array<{
    id: string; sourceAgentId: string; targetAgentId: string; status: string; goal: string;
    acceptanceCriteria: string; runIds: string[]; result?: string;
  }>;
  questions: Array<{
    id: string; delegationId: string; runId: string; question: string; answer?: string;
    status: 'awaiting_answer' | 'delivering' | 'delivered';
  }>;
  edges: Array<{
    id: string; kind: 'delegation'; sourceAgentId: string; targetAgentId: string; status: string; active: boolean;
  }>;
}

const ACTIVE_RUN = new Set(['scheduled', 'running', 'waiting_input', 'cancellation_requested']);
const ACTIVE_DELEGATION = new Set(['running', 'revision_requested']);

export class CoreViewProjector {
  project(state: ProjectProjection): CoreProjectViewV1 {
    const runs = Object.values(state.runs);
    const delegations = Object.values(state.delegations);
    return {
      schemaVersion: 1,
      projectId: state.projectId,
      revision: state.revision,
      agents: Object.values(state.agents).map(agent => {
        const agentRuns = runs.filter(run => run.agentId === agent.id);
        const activeRun = [...agentRuns].reverse().find(run => ACTIVE_RUN.has(run.status));
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          status: this.agentStatus(state, agent.id, activeRun?.status, agentRuns.at(-1)?.status),
          ...(activeRun ? { activeRunId: activeRun.id } : {})
        };
      }),
      runs: runs.map(run => ({
        id: run.id, agentId: run.agentId, delegationId: run.delegationId, status: run.status,
        attempt: run.attempt, result: run.result, error: run.error
      })),
      delegations: delegations.map(delegation => ({
        id: delegation.id, sourceAgentId: delegation.sourceAgentId, targetAgentId: delegation.targetAgentId,
        status: delegation.status, goal: delegation.goal, acceptanceCriteria: delegation.acceptanceCriteria,
        runIds: [...delegation.runIds], result: delegation.result
      })),
      questions: Object.values(state.delegationQuestions).map(question => {
        const run = state.runs[question.runId];
        const status = question.status === 'open' ? 'awaiting_answer'
          : run?.status === 'waiting_input' ? 'delivering'
          : 'delivered';
        return {
          id: question.id, delegationId: question.delegationId, runId: question.runId,
          question: question.question, answer: question.answer, status
        };
      }),
      edges: delegations.map(delegation => ({
        id: delegation.id, kind: 'delegation', sourceAgentId: delegation.sourceAgentId,
        targetAgentId: delegation.targetAgentId, status: delegation.status,
        active: ACTIVE_DELEGATION.has(delegation.status)
      }))
    };
  }

  private agentStatus(
    state: ProjectProjection,
    agentId: string,
    activeStatus: string | undefined,
    latestStatus: string | undefined
  ): AgentViewStatus {
    if (activeStatus === 'waiting_input') return 'waiting_input';
    if (activeStatus === 'cancellation_requested') return 'stopping';
    if (activeStatus === 'running') return 'working';
    if (activeStatus === 'scheduled') return 'queued';
    if (Object.values(state.delegations).some(item => item.sourceAgentId === agentId && item.status === 'result_ready')) return 'review';
    if (latestStatus === 'failed' || latestStatus === 'interrupted') return 'error';
    return 'idle';
  }
}
