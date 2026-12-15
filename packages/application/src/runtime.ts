export interface RuntimeExecutionInput {
  runId: string;
  sessionId: string;
  agentId: string;
  delegationId?: string;
  messages: Array<{ role: 'user' | 'agent' | 'system'; content: string }>;
}

export type RuntimeEvent =
  | { type: 'question'; question: string }
  | { type: 'completed'; result: string }
  | { type: 'failed'; error: string }
  | { type: 'cancelled' }
  | { type: 'disconnected'; reason: string };

export interface RuntimeAdapter {
  readonly id: string;
  execute(input: RuntimeExecutionInput): AsyncIterable<RuntimeEvent>;
  provideInput(input: { runId: string; questionId: string; answer: string }): Promise<AsyncIterable<RuntimeEvent>>;
  cancel(runId: string): Promise<void>;
}
