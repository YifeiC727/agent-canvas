import { DomainEventEnvelope } from '../../domain/src';
import { ApplicationError } from './errors';

export interface AppendResult {
  events: DomainEventEnvelope[];
  replayedCommand: boolean;
}

export interface EventStore {
  readAll(projectId: string): DomainEventEnvelope[];
  resultFor(projectId: string, commandId: string): DomainEventEnvelope[] | undefined;
  append(projectId: string, commandId: string, expectedRevision: number | undefined, events: DomainEventEnvelope[]): AppendResult;
}

export class InMemoryEventStore implements EventStore {
  private readonly projects = new Map<string, DomainEventEnvelope[]>();
  private readonly commandResults = new Map<string, DomainEventEnvelope[]>();

  readAll(projectId: string): DomainEventEnvelope[] {
    return [...(this.projects.get(projectId) ?? [])];
  }

  resultFor(projectId: string, commandId: string): DomainEventEnvelope[] | undefined {
    const result = this.commandResults.get(`${projectId}:${commandId}`);
    return result ? [...result] : undefined;
  }

  append(projectId: string, commandId: string, expectedRevision: number | undefined, events: DomainEventEnvelope[]): AppendResult {
    const commandKey = `${projectId}:${commandId}`;
    const prior = this.commandResults.get(commandKey);
    if (prior) return { events: [...prior], replayedCommand: true };

    const current = this.projects.get(projectId) ?? [];
    if (expectedRevision !== undefined && expectedRevision !== current.length) {
      throw new ApplicationError('conflict', `Expected project revision ${expectedRevision}, received ${current.length}.`);
    }
    events.forEach((event, index) => {
      const expectedSequence = current.length + index + 1;
      if (event.sequence !== expectedSequence) throw new ApplicationError('conflict', `Event sequence ${event.sequence} must be ${expectedSequence}.`);
    });
    const next = [...current, ...events];
    this.projects.set(projectId, next);
    this.commandResults.set(commandKey, [...events]);
    return { events: [...events], replayedCommand: false };
  }
}
