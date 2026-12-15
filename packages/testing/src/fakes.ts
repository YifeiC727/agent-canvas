import { Clock, IdGenerator } from '../../application/src';

export class FixedClock implements Clock {
  constructor(private value = '2026-12-01T12:00:00.000Z') {}
  now(): string { return this.value; }
  set(value: string): void { this.value = value; }
}

export class SequenceIds implements IdGenerator {
  private count = 0;
  next(prefix: string): string {
    this.count += 1;
    return `${prefix}_${String(this.count).padStart(4, '0')}`;
  }
}
