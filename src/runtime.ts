import { Agent, MemorySession, run, setDefaultOpenAIKey } from '@openai/agents';
import { CanvasAgent, ChatMessage } from './protocol';

export interface RuntimeEvidence {
  kind: 'command' | 'file-change' | 'tool';
  label: string;
  detail: string;
  status?: string;
}

export interface RuntimeRunInput {
  agent: CanvasAgent;
  input: string;
  priorMessages: ChatMessage[];
  model?: string;
  apiKey?: string;
  workspacePath: string;
  sessionId?: string;
  signal: AbortSignal;
  onDelta(delta: string): void;
  onEvidence?(evidence: RuntimeEvidence): void;
  onSession?(sessionId: string): void;
}

export interface AgentRuntimeAdapter {
  readonly id: string;
  run(input: RuntimeRunInput): Promise<void>;
}

export class OpenAIAgentsRuntime implements AgentRuntimeAdapter {
  readonly id = 'openai-agents-sdk';
  private readonly sessions = new Map<string, MemorySession>();

  async run(input: RuntimeRunInput): Promise<void> {
    if (!input.apiKey) throw new Error('OpenAI API key is not configured.');
    setDefaultOpenAIKey(input.apiKey);

    let session = this.sessions.get(input.agent.id);
    let prompt = input.input;
    const handoffContext = input.priorMessages
      .filter(message => message.role === 'system')
      .slice(-5)
      .map(message => message.content)
      .join('\n\n');
    if (!session) {
      session = new MemorySession({ sessionId: `agent-canvas-${input.agent.id}` });
      this.sessions.set(input.agent.id, session);
      const history = input.priorMessages
        .slice(-20)
        .map(message => `${message.role === 'user' ? 'User' : message.role === 'system' ? 'Project context' : input.agent.name}: ${message.content}`)
        .join('\n');
      if (history) {
        prompt = `Continue this existing project conversation.\n\n<conversation_history>\n${history}\n</conversation_history>\n\nUser: ${input.input}`;
      }
    }
    if (handoffContext) {
      prompt = `<project_handoffs>\n${handoffContext}\n</project_handoffs>\n\n${prompt}`;
    }

    const agent = new Agent({
      name: input.agent.name,
      instructions: input.agent.instructions || [
        `You are ${input.agent.name}, acting as ${input.agent.role}.`,
        'Work within the current project context.',
        'Be concise, concrete, and explicit about missing evidence.',
        'Do not claim to have changed files or used tools unless a tool result confirms it.'
      ].join(' '),
      model: input.model
    });

    const result = await run(agent, prompt, {
      stream: true,
      session,
      signal: input.signal,
      maxTurns: 10
    });

    for await (const delta of result.toTextStream()) {
      input.onDelta(delta);
    }
    await result.completed;
  }
}
