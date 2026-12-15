import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CodexRuntime } from '../src/codexRuntime';
import { RuntimeEvidence } from '../src/runtime';

async function executable(directory: string, name: string, body: string): Promise<string> {
  const file = path.join(directory, name);
  await writeFile(file, `#!/bin/sh\n${body}\n`, 'utf8');
  await chmod(file, 0o755);
  return file;
}

function input(signal: AbortSignal, messages: string[], evidence: RuntimeEvidence[]) {
  return {
    agent: { id: 'agent-1', name: 'Test Agent', role: 'Tester', instructions: '', status: 'working' as const, position: { x: 0, y: 0 } },
    input: 'test', priorMessages: [], workspacePath: process.cwd(), signal,
    onDelta: (delta: string) => messages.push(delta),
    onEvidence: (item: RuntimeEvidence) => evidence.push(item)
  };
}

async function main(): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'agent-canvas-runtime-'));
  const normal = await executable(directory, 'normal.sh', [
    `printf '%s\\n' '{"type":"thread.started","thread_id":"thread-test"}'`,
    `printf '%s\\n' '{"type":"item.completed","item":{"type":"command_execution","command":"pwd","exit_code":0,"status":"completed"}}'`,
    `printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"OK"}}'`
  ].join('\n'));
  const messages: string[] = [];
  const evidence: RuntimeEvidence[] = [];
  await new CodexRuntime(normal).run(input(new AbortController().signal, messages, evidence));
  assert.deepEqual(messages, ['OK']);
  assert.equal(evidence[0]?.kind, 'command');
  assert.equal(evidence[0]?.status, 'exit 0');

  const stubborn = await executable(directory, 'stubborn.sh', `trap '' TERM\nwhile true; do sleep 1; done`);
  const controller = new AbortController();
  const started = Date.now();
  const run = new CodexRuntime(stubborn).run(input(controller.signal, [], []));
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(run, /cancelled/);
  assert.ok(Date.now() - started < 5000, 'SIGKILL fallback should settle within five seconds');
  process.stdout.write('codexRuntime smoke tests passed\n');
}

void main();
