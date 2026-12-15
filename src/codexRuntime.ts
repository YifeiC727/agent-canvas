import { spawn } from 'child_process';
import { AgentRuntimeAdapter, RuntimeRunInput } from './runtime';

interface CodexEvent {
  type?: string;
  thread_id?: string;
  item?: {
    type?: string;
    text?: string;
    command?: string;
    exit_code?: number | null;
    status?: string;
    changes?: Array<{ path?: string; kind?: string }>;
    server?: string;
    tool?: string;
  };
  message?: string;
}

export class CodexRuntime implements AgentRuntimeAdapter {
  readonly id = 'codex-subscription';

  constructor(private readonly executable: string) {}

  async run(input: RuntimeRunInput): Promise<void> {
    const context = input.priorMessages
      .filter(message => message.role === 'system')
      .slice(-5)
      .map(message => message.content)
      .join('\n\n');
    const prompt = [
      input.agent.instructions || `You are ${input.agent.name}, acting as ${input.agent.role}.`,
      'Do not claim that you delegated to another agent, used a tool, reviewed files, or completed work unless the runtime actually performed that action and produced evidence. Distinguish plans from completed actions.',
      context ? `<project_handoffs>\n${context}\n</project_handoffs>` : '',
      input.input
    ].filter(Boolean).join('\n\n');

    const args = input.sessionId
      ? ['exec', 'resume', '--json', '--skip-git-repo-check', input.sessionId, prompt]
      : [
          'exec',
          '--json',
          '--sandbox', 'read-only',
          '--skip-git-repo-check',
          '--thread-source', 'vscode',
          '-C', input.workspacePath,
          prompt
        ];

    await new Promise<void>((resolve, reject) => {
      const child = spawn(this.executable, args, {
        cwd: input.workspacePath,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let stdoutBuffer = '';
      let stderr = '';
      let settled = false;
      let forceKillTimer: NodeJS.Timeout | undefined;

      const abort = () => {
        if (child.killed) return;
        child.kill('SIGTERM');
        forceKillTimer = setTimeout(() => {
          if (!settled) child.kill('SIGKILL');
        }, 3000);
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        if (forceKillTimer) clearTimeout(forceKillTimer);
        input.signal.removeEventListener('abort', abort);
        child.kill('SIGTERM');
        reject(error instanceof Error ? error : new Error(String(error)));
      };
      input.signal.addEventListener('abort', abort, { once: true });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split('\n');
        stdoutBuffer = lines.pop() ?? '';
        try {
          for (const line of lines) this.handleLine(line, input);
        } catch (error) {
          fail(error);
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });
      child.on('error', error => {
        fail(new Error(`Unable to start Codex runtime: ${error.message}`));
      });
      child.on('close', code => {
        if (settled) return;
        if (forceKillTimer) clearTimeout(forceKillTimer);
        input.signal.removeEventListener('abort', abort);
        try {
          if (stdoutBuffer.trim()) this.handleLine(stdoutBuffer, input);
        } catch (error) {
          fail(error);
          return;
        }
        settled = true;
        if (input.signal.aborted) {
          reject(new Error('Codex run cancelled.'));
        } else if (code === 0) {
          resolve();
        } else {
          const detail = stderr.trim().split('\n').slice(-4).join('\n');
          reject(new Error(`Codex exited with code ${code}.${detail ? `\n${detail}` : ''}`));
        }
      });
    });
  }

  private handleLine(line: string, input: RuntimeRunInput): void {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return;
    try {
      const event = JSON.parse(trimmed) as CodexEvent;
      if (event.type === 'thread.started' && event.thread_id) {
        input.onSession?.(event.thread_id);
      }
      if (event.type === 'item.completed' && event.item?.type === 'agent_message' && event.item.text) {
        input.onDelta(event.item.text);
      }
      if (event.type === 'item.completed' && event.item?.type === 'command_execution') {
        input.onEvidence?.({
          kind: 'command',
          label: 'Shell command',
          detail: (event.item.command || 'Command details unavailable').slice(0, 300),
          status: event.item.exit_code === null || event.item.exit_code === undefined ? event.item.status : `exit ${event.item.exit_code}`
        });
      }
      if (event.type === 'item.completed' && event.item?.type === 'file_change') {
        const detail = event.item.changes?.map(change => `${change.kind || 'changed'} ${change.path || 'unknown file'}`).join(', ');
        input.onEvidence?.({ kind: 'file-change', label: 'File change', detail: (detail || 'File change reported by Codex').slice(0, 300), status: event.item.status });
      }
      if (event.type === 'item.completed' && event.item?.type === 'mcp_tool_call') {
        input.onEvidence?.({ kind: 'tool', label: 'Tool call', detail: `${event.item.server || 'MCP'} · ${event.item.tool || 'unknown tool'}`, status: event.item.status });
      }
      if (event.type === 'error' && event.message) throw new Error(event.message);
    } catch (error) {
      if (error instanceof SyntaxError) return;
      throw error;
    }
  }
}
