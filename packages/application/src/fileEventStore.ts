import * as fs from 'fs';
import * as path from 'path';
import { DomainEventEnvelope } from '../../domain/src';
import { ApplicationError } from './errors';
import { AppendResult, EventStore } from './eventStore';

interface DurableCommandRecord {
  kind: 'command';
  protocolVersion: 1;
  projectId: string;
  commandId: string;
  events: DomainEventEnvelope[];
}

export class FileEventStore implements EventStore {
  private readonly projects = new Map<string, DomainEventEnvelope[]>();
  private readonly commandResults = new Map<string, DomainEventEnvelope[]>();

  constructor(readonly filePath: string) {
    this.load();
  }

  readAll(projectId: string): DomainEventEnvelope[] {
    return structuredClone(this.projects.get(projectId) ?? []);
  }

  resultFor(projectId: string, commandId: string): DomainEventEnvelope[] | undefined {
    const events = this.commandResults.get(`${projectId}:${commandId}`);
    return events ? structuredClone(events) : undefined;
  }

  append(projectId: string, commandId: string, expectedRevision: number | undefined, events: DomainEventEnvelope[]): AppendResult {
    const key = `${projectId}:${commandId}`;
    const prior = this.commandResults.get(key);
    if (prior) return { events: structuredClone(prior), replayedCommand: true };
    const current = this.projects.get(projectId) ?? [];
    if (expectedRevision !== undefined && expectedRevision !== current.length) {
      throw new ApplicationError('conflict', `Expected project revision ${expectedRevision}, received ${current.length}.`);
    }
    events.forEach((event, index) => {
      if (event.projectId !== projectId) throw new ApplicationError('invalid_command', 'Event project does not match append target.');
      const expected = current.length + index + 1;
      if (event.sequence !== expected) throw new ApplicationError('conflict', `Event sequence ${event.sequence} must be ${expected}.`);
      if (event.correlationId !== commandId) throw new ApplicationError('invalid_command', 'Event correlation does not match command.');
    });
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const handle = fs.openSync(this.filePath, 'a');
    try {
      const record: DurableCommandRecord = { kind: 'command', protocolVersion: 1, projectId, commandId, events };
      fs.writeSync(handle, `${JSON.stringify(record)}\n`);
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    this.projects.set(projectId, [...current, ...structuredClone(events)]);
    this.commandResults.set(key, structuredClone(events));
    return { events: structuredClone(events), replayedCommand: false };
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    const content = fs.readFileSync(this.filePath, 'utf8');
    if (!content.trim()) return;
    const seenIds = new Set<string>();
    for (const [index, line] of content.split('\n').entries()) {
      if (!line.trim()) continue;
      let record: DurableCommandRecord;
      try {
        record = JSON.parse(line) as DurableCommandRecord;
      } catch {
        throw new ApplicationError('invalid_command', `Corrupt command record JSON at line ${index + 1}.`);
      }
      if (record.kind !== 'command' || record.protocolVersion !== 1 || typeof record.projectId !== 'string' || typeof record.commandId !== 'string' || !Array.isArray(record.events)) {
        throw new ApplicationError('invalid_command', `Invalid command record at line ${index + 1}.`);
      }
      const key = `${record.projectId}:${record.commandId}`;
      if (this.commandResults.has(key)) throw new ApplicationError('conflict', `Duplicate command receipt ${record.commandId}.`);
      const current = this.projects.get(record.projectId) ?? [];
      for (const event of record.events) {
        if (event.protocolVersion !== 1 || event.projectId !== record.projectId || event.correlationId !== record.commandId || typeof event.eventId !== 'string' || !Number.isInteger(event.sequence)) {
          throw new ApplicationError('invalid_command', `Invalid event envelope at line ${index + 1}.`);
        }
        if (seenIds.has(event.eventId)) throw new ApplicationError('conflict', `Duplicate event ${event.eventId} in durable store.`);
        seenIds.add(event.eventId);
        if (event.sequence !== current.length + 1) {
          throw new ApplicationError('conflict', `Event sequence ${event.sequence} is not contiguous for ${event.projectId}.`);
        }
        current.push(event);
      }
      this.projects.set(record.projectId, current);
      this.commandResults.set(key, record.events);
    }
  }
}
