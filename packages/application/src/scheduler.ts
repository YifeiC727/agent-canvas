import { AgentRun, ProjectProjection } from '../../domain/src';
import { ApplicationError } from './errors';

export interface SchedulerPolicy {
  maxConcurrentProjectRuns: number;
}

const ACTIVE_STATUSES: ReadonlySet<AgentRun['status']> = new Set(['running', 'waiting_input', 'cancellation_requested']);

export class Scheduler {
  constructor(private readonly policy: SchedulerPolicy) {
    if (!Number.isInteger(policy.maxConcurrentProjectRuns) || policy.maxConcurrentProjectRuns < 1) {
      throw new ApplicationError('invalid_policy', 'Project concurrency must be a positive integer.');
    }
  }

  assertMayStart(state: ProjectProjection, runId: string): void {
    const candidate = state.runs[runId];
    if (!candidate) throw new ApplicationError('not_found', 'Run does not exist.');
    if (candidate.status !== 'scheduled') {
      throw new ApplicationError('invalid_transition', `Cannot schedule Run from ${candidate.status}.`);
    }

    const activeRuns = Object.values(state.runs).filter(run => ACTIVE_STATUSES.has(run.status));
    if (activeRuns.some(run => run.sessionId === candidate.sessionId)) {
      throw new ApplicationError('session_busy', 'The Session already has an active Run.');
    }
    if (activeRuns.length >= this.policy.maxConcurrentProjectRuns) {
      throw new ApplicationError('project_busy', 'The Project concurrency limit has been reached.');
    }
  }

  nextStartable(state: ProjectProjection): AgentRun | undefined {
    const scheduled = Object.values(state.runs)
      .filter(run => run.status === 'scheduled')
      .sort((left, right) => left.id.localeCompare(right.id));
    return scheduled.find(run => {
      try {
        this.assertMayStart(state, run.id);
        return true;
      } catch (error) {
        if (error instanceof ApplicationError && (error.code === 'session_busy' || error.code === 'project_busy')) return false;
        throw error;
      }
    });
  }
}
