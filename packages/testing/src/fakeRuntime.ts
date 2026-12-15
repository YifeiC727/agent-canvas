import { RuntimeAdapter, RuntimeEvent, RuntimeExecutionInput } from '../../application/src';

export class FakeRuntime implements RuntimeAdapter {
  readonly id = 'fake-runtime';
  readonly executions: RuntimeExecutionInput[] = [];
  readonly cancellationRequests: string[] = [];
  readonly providedInputs: Array<{ runId: string; questionId: string; answer: string }> = [];
  private readonly scripts: RuntimeEvent[][] = [];
  private readonly resumeScripts: RuntimeEvent[][] = [];
  private inputFailure?: Error;

  enqueue(...events: RuntimeEvent[]): void {
    this.scripts.push(events);
  }

  enqueueResume(...events: RuntimeEvent[]): void {
    this.resumeScripts.push(events);
  }

  failNextInput(error = new Error('Fake Runtime input delivery failed.')): void {
    this.inputFailure = error;
  }

  async *execute(input: RuntimeExecutionInput): AsyncIterable<RuntimeEvent> {
    this.executions.push(structuredClone(input));
    const script = this.scripts.shift();
    if (!script) throw new Error(`No Fake Runtime script configured for ${input.runId}.`);
    for (const event of script) yield structuredClone(event);
  }

  async cancel(runId: string): Promise<void> {
    this.cancellationRequests.push(runId);
  }

  async provideInput(input: { runId: string; questionId: string; answer: string }): Promise<AsyncIterable<RuntimeEvent>> {
    this.providedInputs.push(structuredClone(input));
    if (this.inputFailure) {
      const error = this.inputFailure;
      this.inputFailure = undefined;
      throw error;
    }
    const script = this.resumeScripts.shift();
    if (!script) throw new Error(`No Fake Runtime resume script configured for ${input.runId}.`);
    return (async function* () {
      for (const event of script) yield structuredClone(event);
    })();
  }
}
