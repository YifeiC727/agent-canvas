import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApplicationError, ContextCompiler, FileEventStore, HandoffPacketCompiler, InMemoryEventStore, Orchestrator, RunCoordinator, Scheduler } from '../../packages/application/src';
import { canAgentReadMessage, parseCommand, replay } from '../../packages/domain/src';
import { FakeRuntime, FixedClock, SequenceIds } from '../../packages/testing/src';
import { CoreViewProjector } from '../../packages/presentation/src';
import { isUiCommand } from '../../src/protocol';
import { CoreHost } from '../../src/coreHost';

function harness() {
  const store = new InMemoryEventStore();
  const orchestrator = new Orchestrator(store, new FixedClock(), new SequenceIds());
  let commandNumber = 0;
  const issue = (type: string, payload: unknown, actor: { type: 'user' | 'agent' | 'system'; id: string } = { type: 'user', id: 'user_1' }, expectedProjectRevision?: number) => {
    commandNumber += 1;
    return orchestrator.handle({
      protocolVersion: 1,
      commandId: `cmd_${commandNumber}`,
      projectId: 'project_1',
      expectedProjectRevision,
      issuedAt: '2026-12-01T12:00:00.000Z',
      actor,
      type,
      payload
    });
  };
  const setupAgents = () => {
    const a = issue('agent.create', { name: 'Agent A', role: 'Researcher' }).events[0].payload as { agentId: string };
    const b = issue('agent.create', { name: 'Agent B', role: 'Reviewer' }).events[0].payload as { agentId: string };
    const sessionA = issue('session.open', { agentId: a.agentId }).events[0].payload as { sessionId: string };
    const sessionB = issue('session.open', { agentId: b.agentId }).events[0].payload as { sessionId: string };
    return { agentA: a.agentId, agentB: b.agentId, sessionA: sessionA.sessionId, sessionB: sessionB.sessionId };
  };
  return { store, orchestrator, issue, setupAgents };
}

test('runtime schema rejects a malformed command', () => {
  assert.throws(() => parseCommand({ type: 'agent.create' }), /protocolVersion/);
});

test('VS Code bridge rejects unversioned and incompatible UI messages', () => {
  assert.equal(isUiCommand({ type: 'ready' }), false);
  assert.equal(isUiCommand({ protocolVersion: 2, type: 'ready' }), false);
  assert.equal(isUiCommand({ protocolVersion: 1, type: 'unknown.command' }), false);
  assert.equal(isUiCommand({ protocolVersion: 1, type: 'chat.send', payload: { agentId: 'a' } }), false);
  assert.equal(isUiCommand({ protocolVersion: 1, type: 'agent.move', payload: { agentId: 'a', x: NaN, y: 10 } }), false);
  assert.equal(isUiCommand({ protocolVersion: 1, type: 'ready' }), true);
  assert.equal(isUiCommand({ protocolVersion: 1, type: 'chat.send', payload: { agentId: 'a', content: 'hello' } }), true);
});

test('direct messages are private to the selected Agent until explicitly shared', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Private candidate detail' });
  const messageId = (submitted.events[0].payload as { messageId: string }).messageId;
  let state = h.orchestrator.state('project_1');
  assert.equal(canAgentReadMessage(state, messageId, ids.agentA), true);
  assert.equal(canAgentReadMessage(state, messageId, ids.agentB), false);

  h.issue('message.share', { messageId, scope: { type: 'agents', agentIds: [ids.agentB] } });
  state = h.orchestrator.state('project_1');
  assert.equal(canAgentReadMessage(state, messageId, ids.agentB), true);
});

test('Agent text claiming collaboration cannot create a Delegation', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('message.submit', { sessionId: ids.sessionA, content: 'I contacted Agent B and we completed the work.' }, { type: 'agent', id: ids.agentA });
  assert.deepEqual(h.orchestrator.state('project_1').delegations, {});
});

test('a Delegation grants the target only its explicit message references', () => {
  const h = harness();
  const ids = h.setupAgents();
  const included = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Share this requirement' }).events[0].payload as { messageId: string };
  const excluded = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Keep this private' }).events[0].payload as { messageId: string };
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review the requirement', acceptanceCriteria: 'Return a cited finding', messageRefs: [included.messageId]
  });
  const state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  assert.equal(canAgentReadMessage(state, included.messageId, ids.agentB), false);
  assert.equal(canAgentReadMessage(state, included.messageId, ids.agentB, { delegationId: delegation.id }), true);
  assert.equal(canAgentReadMessage(state, excluded.messageId, ids.agentB), false);
});

test('Context Compiler includes authorized project and active-delegation messages without leaking old delegation context', () => {
  const h = harness();
  const ids = h.setupAgents();
  const privateMessage = h.issue('message.submit', { sessionId: ids.sessionA, content: 'A private note' }).events[0].payload as { messageId: string };
  const projectMessage = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Shared project fact' }).events[0].payload as { messageId: string };
  h.issue('message.share', { messageId: projectMessage.messageId, scope: { type: 'project' } });
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review private reference', acceptanceCriteria: 'Return a result', messageRefs: [privateMessage.messageId]
  });
  const state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const compiler = new ContextCompiler();
  const direct = compiler.compile(state, { sessionId: ids.sessionB });
  assert.deepEqual(direct.messages.map(message => message.content), ['Shared project fact']);
  const delegated = compiler.compile(state, { sessionId: ids.sessionB, delegationId: delegation.id });
  assert.deepEqual(delegated.messages.map(message => message.content).sort(), ['A private note', 'Shared project fact']);
});

test('A to B result, revision, and acceptance remain distinct state transitions', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review architecture', acceptanceCriteria: 'Identify one verified risk', messageRefs: []
  });
  let state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const firstRun = delegation.runIds[0];

  h.issue('run.start', { runId: firstRun }, { type: 'system', id: 'runtime' });
  h.issue('delegation.resultReady', { delegationId: delegation.id, runId: firstRun, result: 'Initial finding' }, { type: 'system', id: 'runtime' });
  state = h.orchestrator.state('project_1');
  assert.equal(state.delegations[delegation.id].status, 'result_ready');
  assert.notEqual(state.delegations[delegation.id].status, 'accepted');

  h.issue('delegation.requestRevision', { delegationId: delegation.id, feedback: 'Add evidence' });
  state = h.orchestrator.state('project_1');
  const secondRun = state.delegations[delegation.id].runIds[1];
  assert.equal(state.delegations[delegation.id].revision, 1);
  h.issue('run.start', { runId: secondRun }, { type: 'system', id: 'runtime' });
  h.issue('delegation.resultReady', { delegationId: delegation.id, runId: secondRun, result: 'Finding with evidence' }, { type: 'system', id: 'runtime' });
  h.issue('delegation.accept', { delegationId: delegation.id });
  state = h.orchestrator.state('project_1');
  assert.equal(state.delegations[delegation.id].status, 'accepted');
  assert.equal(state.runs[firstRun].status, 'succeeded');
  assert.equal(state.runs[secondRun].status, 'succeeded');
});

test('duplicate command IDs return the original events without appending', () => {
  const store = new InMemoryEventStore();
  const orchestrator = new Orchestrator(store, new FixedClock(), new SequenceIds());
  const command = {
    protocolVersion: 1, commandId: 'same', projectId: 'project_1', issuedAt: '2026-12-01T12:00:00.000Z',
    actor: { type: 'user', id: 'user_1' }, type: 'agent.create', payload: { name: 'A', role: 'R' }
  };
  const first = orchestrator.handle(command);
  orchestrator.handle({ ...command, commandId: 'another', payload: { name: 'B', role: 'R' } });
  const second = orchestrator.handle(command);
  assert.equal(second.replayedCommand, true);
  assert.deepEqual(second.events, first.events);
  assert.equal(store.readAll('project_1').length, 2);
});

test('stale expected revision is rejected', () => {
  const h = harness();
  h.issue('agent.create', { name: 'A', role: 'R' }, { type: 'user', id: 'user_1' }, 0);
  assert.throws(
    () => h.issue('agent.create', { name: 'B', role: 'R' }, { type: 'user', id: 'user_1' }, 0),
    (error: unknown) => error instanceof ApplicationError && error.code === 'conflict'
  );
});

test('event replay deterministically reproduces the current projection', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('message.submit', { sessionId: ids.sessionA, content: 'Replay me' });
  const events = h.store.readAll('project_1');
  assert.deepEqual(replay('project_1', events), h.orchestrator.state('project_1'));
});

test('event replay ignores duplicate delivery by event ID', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review', acceptanceCriteria: 'Return result', messageRefs: []
  });
  const firstState = h.orchestrator.state('project_1');
  const delegation = Object.values(firstState.delegations)[0];
  h.issue('run.start', { runId: delegation.runIds[0] }, { type: 'system', id: 'runtime' });
  h.issue('delegation.resultReady', { delegationId: delegation.id, runId: delegation.runIds[0], result: 'v1' }, { type: 'system', id: 'runtime' });
  h.issue('delegation.requestRevision', { delegationId: delegation.id, feedback: 'revise' });
  const events = h.store.readAll('project_1');
  assert.deepEqual(replay('project_1', [...events, events[events.length - 1]]), replay('project_1', events));
});

test('an Agent cannot broaden a private message scope', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'private' });
  const messageId = (submitted.events[0].payload as { messageId: string }).messageId;
  assert.throws(
    () => h.issue('message.share', { messageId, scope: { type: 'project' } }, { type: 'agent', id: ids.agentA }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'permission_denied'
  );
});

test('cancellation request is semantically idempotent', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Long task' });
  const runId = (submitted.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  const first = h.issue('run.cancel', { runId });
  const second = h.issue('run.cancel', { runId });
  assert.equal(first.events.length, 1);
  assert.equal(second.events.length, 0);
  assert.equal(h.orchestrator.state('project_1').runs[runId].status, 'cancellation_requested');
});

test('Scheduler permits only one active Run per Session', () => {
  const h = harness();
  const ids = h.setupAgents();
  const first = h.issue('message.submit', { sessionId: ids.sessionA, content: 'First task' });
  const second = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Second task' });
  const firstRunId = (first.events[1].payload as { runId: string }).runId;
  const secondRunId = (second.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId: firstRunId }, { type: 'system', id: 'runtime' });

  const scheduler = new Scheduler({ maxConcurrentProjectRuns: 3 });
  assert.throws(
    () => scheduler.assertMayStart(h.orchestrator.state('project_1'), secondRunId),
    (error: unknown) => error instanceof ApplicationError && error.code === 'session_busy'
  );
});

test('Scheduler enforces the Project concurrency limit across Sessions', () => {
  const h = harness();
  const ids = h.setupAgents();
  const first = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Agent A task' });
  const second = h.issue('message.submit', { sessionId: ids.sessionB, content: 'Agent B task' });
  const firstRunId = (first.events[1].payload as { runId: string }).runId;
  const secondRunId = (second.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId: firstRunId }, { type: 'system', id: 'runtime' });

  const scheduler = new Scheduler({ maxConcurrentProjectRuns: 1 });
  assert.throws(
    () => scheduler.assertMayStart(h.orchestrator.state('project_1'), secondRunId),
    (error: unknown) => error instanceof ApplicationError && error.code === 'project_busy'
  );
});

test('Runtime cancellation acknowledgement is required before a Run is cancelled', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Stop this safely' });
  const runId = (submitted.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  h.issue('run.cancel', { runId });
  assert.equal(h.orchestrator.state('project_1').runs[runId].status, 'cancellation_requested');
  assert.throws(
    () => h.issue('run.cancelAcknowledged', { runId }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'permission_denied'
  );
  h.issue('run.cancelAcknowledged', { runId }, { type: 'system', id: 'runtime-supervisor' });
  assert.equal(h.orchestrator.state('project_1').runs[runId].status, 'cancelled');
});

test('direct Runs have distinct success, failure, and interruption terminal states', () => {
  const successful = harness();
  const successIds = successful.setupAgents();
  const successSubmit = successful.issue('message.submit', { sessionId: successIds.sessionA, content: 'Complete' });
  const successRun = (successSubmit.events[1].payload as { runId: string }).runId;
  successful.issue('run.start', { runId: successRun }, { type: 'system', id: 'runtime' });
  successful.issue('run.succeed', { runId: successRun, result: 'Done' }, { type: 'system', id: 'runtime' });
  assert.equal(successful.orchestrator.state('project_1').runs[successRun].status, 'succeeded');

  const failed = harness();
  const failedIds = failed.setupAgents();
  const failedSubmit = failed.issue('message.submit', { sessionId: failedIds.sessionA, content: 'Fail' });
  const failedRun = (failedSubmit.events[1].payload as { runId: string }).runId;
  failed.issue('run.start', { runId: failedRun }, { type: 'system', id: 'runtime' });
  failed.issue('run.fail', { runId: failedRun, error: 'Provider rejected request' }, { type: 'system', id: 'runtime' });
  assert.equal(failed.orchestrator.state('project_1').runs[failedRun].status, 'failed');

  const interrupted = harness();
  const interruptedIds = interrupted.setupAgents();
  const interruptedSubmit = interrupted.issue('message.submit', { sessionId: interruptedIds.sessionA, content: 'Disconnect' });
  const interruptedRun = (interruptedSubmit.events[1].payload as { runId: string }).runId;
  interrupted.issue('run.start', { runId: interruptedRun }, { type: 'system', id: 'runtime' });
  interrupted.issue('run.interrupt', { runId: interruptedRun, reason: 'Runtime connection lost' }, { type: 'system', id: 'runtime-supervisor' });
  assert.equal(interrupted.orchestrator.state('project_1').runs[interruptedRun].status, 'interrupted');
});

test('terminal Runs reject later contradictory outcomes', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'One outcome only' });
  const runId = (submitted.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  h.issue('run.succeed', { runId, result: 'Done' }, { type: 'system', id: 'runtime' });
  assert.throws(
    () => h.issue('run.fail', { runId, error: 'Too late' }, { type: 'system', id: 'runtime' }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'invalid_transition'
  );
});

test('RunCoordinator completes direct work through the Runtime port with authorized context', async () => {
  const h = harness();
  const ids = h.setupAgents();
  const privateA = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Agent A private request' });
  const runId = (privateA.events[1].payload as { runId: string }).runId;
  h.issue('message.submit', { sessionId: ids.sessionB, content: 'Agent B secret' }, { type: 'agent', id: ids.agentB });

  const runtime = new FakeRuntime();
  runtime.enqueue({ type: 'completed', result: 'Direct result' });
  const coordinator = new RunCoordinator(h.orchestrator, runtime, new FixedClock(), new SequenceIds());
  await coordinator.execute('project_1', runId);

  const run = h.orchestrator.state('project_1').runs[runId];
  assert.equal(run.status, 'succeeded');
  assert.equal(run.result, 'Direct result');
  assert.deepEqual(runtime.executions[0].messages.map(message => message.content), ['Agent A private request']);
});

test('RunCoordinator maps delegated completion to result ready instead of implicit acceptance', async () => {
  const h = harness();
  const ids = h.setupAgents();
  const sourceMessage = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Review this fact' }).events[0].payload as { messageId: string };
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review fact', acceptanceCriteria: 'Return a result', messageRefs: [sourceMessage.messageId]
  });
  const state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runtime = new FakeRuntime();
  runtime.enqueue({ type: 'completed', result: 'Reviewed' });
  const coordinator = new RunCoordinator(h.orchestrator, runtime, new FixedClock(), new SequenceIds());
  await coordinator.execute('project_1', delegation.runIds[0]);

  const completed = h.orchestrator.state('project_1');
  assert.equal(completed.delegations[delegation.id].status, 'result_ready');
  assert.equal(completed.runs[delegation.runIds[0]].status, 'succeeded');
  assert.equal(runtime.executions[0].messages.length, 1);
  assert.match(runtime.executions[0].messages[0].content, /HANDOFF_PACKET_V1/);
  assert.match(runtime.executions[0].messages[0].content, /Review this fact/);
});

test('RunCoordinator treats a Runtime stream without terminal evidence as interrupted', async () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'May disconnect' });
  const runId = (submitted.events[1].payload as { runId: string }).runId;
  const runtime = new FakeRuntime();
  runtime.enqueue();
  const coordinator = new RunCoordinator(h.orchestrator, runtime, new FixedClock(), new SequenceIds());
  await coordinator.execute('project_1', runId);
  assert.equal(h.orchestrator.state('project_1').runs[runId].status, 'interrupted');
});

test('a completion observed before cancellation acknowledgement wins the terminal race', () => {
  const h = harness();
  const ids = h.setupAgents();
  const submitted = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Almost done' });
  const runId = (submitted.events[1].payload as { runId: string }).runId;
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  h.issue('run.cancel', { runId });
  h.issue('run.succeed', { runId, result: 'Completed before cancellation acknowledgement' }, { type: 'system', id: 'runtime' });
  assert.equal(h.orchestrator.state('project_1').runs[runId].status, 'succeeded');
  assert.throws(
    () => h.issue('run.cancelAcknowledged', { runId }, { type: 'system', id: 'runtime' }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'invalid_transition'
  );
});

test('delegated Run terminal failures propagate to the Delegation projection', () => {
  for (const terminal of ['run.fail', 'run.interrupt', 'run.cancelAcknowledged'] as const) {
    const h = harness();
    const ids = h.setupAgents();
    h.issue('delegation.create', {
      sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
      goal: 'Review', acceptanceCriteria: 'Return evidence', messageRefs: []
    });
    let state = h.orchestrator.state('project_1');
    const delegation = Object.values(state.delegations)[0];
    const runId = delegation.runIds[0];
    h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
    if (terminal === 'run.cancelAcknowledged') h.issue('run.cancel', { runId });
    const payload = terminal === 'run.fail' ? { runId, error: 'failed' }
      : terminal === 'run.interrupt' ? { runId, reason: 'lost' }
      : { runId };
    h.issue(terminal, payload, { type: 'system', id: 'runtime' });
    state = h.orchestrator.state('project_1');
    const expected = terminal === 'run.fail' ? 'failed' : terminal === 'run.interrupt' ? 'interrupted' : 'cancelled';
    assert.equal(state.delegations[delegation.id].status, expected);
  }
});

test('RunCoordinator pump drains queued Runs under the configured concurrency limit', async () => {
  const store = new InMemoryEventStore();
  const clock = new FixedClock();
  const ids = new SequenceIds();
  const scheduler = new Scheduler({ maxConcurrentProjectRuns: 1 });
  const orchestrator = new Orchestrator(store, clock, ids, scheduler);
  let command = 0;
  const issue = (type: string, payload: unknown) => orchestrator.handle({
    protocolVersion: 1, commandId: `pump_${++command}`, projectId: 'pump_project', issuedAt: clock.now(),
    actor: { type: 'user', id: 'user' }, type, payload
  });
  const agentA = (issue('agent.create', { name: 'A', role: 'R' }).events[0].payload as { agentId: string }).agentId;
  const agentB = (issue('agent.create', { name: 'B', role: 'R' }).events[0].payload as { agentId: string }).agentId;
  const sessionA = (issue('session.open', { agentId: agentA }).events[0].payload as { sessionId: string }).sessionId;
  const sessionB = (issue('session.open', { agentId: agentB }).events[0].payload as { sessionId: string }).sessionId;
  issue('message.submit', { sessionId: sessionA, content: 'A work' });
  issue('message.submit', { sessionId: sessionB, content: 'B work' });
  const runtime = new FakeRuntime();
  runtime.enqueue({ type: 'completed', result: 'A done' });
  runtime.enqueue({ type: 'completed', result: 'B done' });
  const coordinator = new RunCoordinator(orchestrator, runtime, clock, new SequenceIds(), new ContextCompiler(), scheduler);
  await coordinator.pump('pump_project');
  assert.deepEqual(Object.values(orchestrator.state('pump_project').runs).map(run => run.status), ['succeeded', 'succeeded']);
  assert.equal(runtime.executions.length, 2);
});

test('Agent delegation proposals create no collaboration Run until user approval', () => {
  const h = harness();
  const ids = h.setupAgents();
  const referenced = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Reviewable fact' }).events[0].payload as { messageId: string };
  const beforeRuns = Object.keys(h.orchestrator.state('project_1').runs).length;
  const proposed = h.issue('delegation.propose', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review the fact', acceptanceCriteria: 'Return evidence', messageRefs: [referenced.messageId]
  }, { type: 'agent', id: ids.agentA });
  const proposalId = (proposed.events[0].payload as { proposalId: string }).proposalId;
  let state = h.orchestrator.state('project_1');
  assert.equal(state.delegationProposals[proposalId].status, 'pending');
  assert.equal(Object.keys(state.delegations).length, 0);
  assert.equal(Object.keys(state.runs).length, beforeRuns);

  h.issue('delegation.approveProposal', { proposalId });
  state = h.orchestrator.state('project_1');
  assert.equal(state.delegationProposals[proposalId].status, 'approved');
  assert.equal(Object.keys(state.delegations).length, 1);
  assert.equal(Object.keys(state.runs).length, beforeRuns + 1);
});

test('Agent cannot bypass proposal review by directly creating a Delegation', () => {
  const h = harness();
  const ids = h.setupAgents();
  assert.throws(
    () => h.issue('delegation.create', {
      sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
      goal: 'Bypass', acceptanceCriteria: 'None', messageRefs: []
    }, { type: 'agent', id: ids.agentA }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'permission_denied'
  );
});

test('rejected delegation proposals create no Delegation or Run', () => {
  const h = harness();
  const ids = h.setupAgents();
  const proposed = h.issue('delegation.propose', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Unneeded work', acceptanceCriteria: 'None', messageRefs: []
  }, { type: 'agent', id: ids.agentA });
  const proposalId = (proposed.events[0].payload as { proposalId: string }).proposalId;
  h.issue('delegation.rejectProposal', { proposalId, reason: 'Not worth the cost' });
  const state = h.orchestrator.state('project_1');
  assert.equal(state.delegationProposals[proposalId].status, 'rejected');
  assert.equal(Object.keys(state.delegations).length, 0);
  assert.equal(Object.keys(state.runs).length, 0);
});

test('Handoff Packet contains only explicit references and auditable contract fields', () => {
  const h = harness();
  const ids = h.setupAgents();
  const included = h.issue('message.submit', { sessionId: ids.sessionA, content: 'Explicit evidence' }).events[0].payload as { messageId: string };
  h.issue('message.submit', { sessionId: ids.sessionA, content: 'Private unrelated note' });
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Audit the evidence', acceptanceCriteria: 'Cite the explicit evidence', messageRefs: [included.messageId]
  });
  const state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const packet = new HandoffPacketCompiler().compile(state, delegation.id);
  assert.equal(packet.goal, 'Audit the evidence');
  assert.equal(packet.acceptanceCriteria, 'Cite the explicit evidence');
  assert.deepEqual(packet.references.map(reference => reference.content), ['Explicit evidence']);
  assert.equal(JSON.stringify(packet).includes('Private unrelated note'), false);
});

test('an answer remains waiting until the Runtime acknowledges input delivery', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review', acceptanceCriteria: 'Return evidence', messageRefs: []
  });
  let state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runId = delegation.runIds[0];
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  const asked = h.issue('delegation.askQuestion', {
    delegationId: delegation.id, runId, question: 'Which source is authoritative?'
  }, { type: 'agent', id: ids.agentB });
  const questionId = (asked.events[0].payload as { questionId: string }).questionId;
  state = h.orchestrator.state('project_1');
  assert.equal(state.runs[runId].status, 'waiting_input');
  assert.equal(state.delegationQuestions[questionId].status, 'open');

  h.issue('delegation.answerQuestion', { questionId, answer: 'Use the signed report.' }, { type: 'agent', id: ids.agentA });
  state = h.orchestrator.state('project_1');
  assert.equal(state.runs[runId].status, 'waiting_input');
  assert.equal(state.delegationQuestions[questionId].status, 'answered');
  h.issue('run.inputAcknowledged', { runId, questionId }, { type: 'system', id: 'runtime' });
  state = h.orchestrator.state('project_1');
  assert.equal(state.runs[runId].status, 'running');
  const packet = new HandoffPacketCompiler().compile(state, delegation.id);
  assert.deepEqual(packet.questions, [{ questionId, question: 'Which source is authoritative?', answer: 'Use the signed report.' }]);
});

test('RunCoordinator pauses on a structured Runtime question and resumes the same Run after delivery', async () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review', acceptanceCriteria: 'Return evidence', messageRefs: []
  });
  let state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runId = delegation.runIds[0];
  const runtime = new FakeRuntime();
  runtime.enqueue({ type: 'question', question: 'Which source is authoritative?' });
  runtime.enqueueResume({ type: 'completed', result: 'Used the signed report.' });
  const coordinator = new RunCoordinator(h.orchestrator, runtime, new FixedClock(), new SequenceIds());

  await coordinator.execute('project_1', runId);
  state = h.orchestrator.state('project_1');
  const question = Object.values(state.delegationQuestions)[0];
  assert.equal(state.runs[runId].status, 'waiting_input');
  assert.equal(question.status, 'open');

  await coordinator.answerQuestion('project_1', question.id, 'Use the signed report.');
  state = h.orchestrator.state('project_1');
  assert.equal(state.runs[runId].status, 'succeeded');
  assert.equal(state.delegations[delegation.id].status, 'result_ready');
  assert.deepEqual(runtime.providedInputs, [{ runId, questionId: question.id, answer: 'Use the signed report.' }]);
});

test('Runtime input-delivery failure preserves the answer and interrupts the collaboration visibly', async () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review', acceptanceCriteria: 'Return evidence', messageRefs: []
  });
  let state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runId = delegation.runIds[0];
  const runtime = new FakeRuntime();
  runtime.enqueue({ type: 'question', question: 'Need a source' });
  const coordinator = new RunCoordinator(h.orchestrator, runtime, new FixedClock(), new SequenceIds());
  await coordinator.execute('project_1', runId);
  const question = Object.values(h.orchestrator.state('project_1').delegationQuestions)[0];
  runtime.failNextInput(new Error('connection closed'));

  await coordinator.answerQuestion('project_1', question.id, 'Use source A');
  state = h.orchestrator.state('project_1');
  assert.equal(state.delegationQuestions[question.id].status, 'answered');
  assert.equal(state.runs[runId].status, 'interrupted');
  assert.match(state.runs[runId].error ?? '', /connection closed/);
  assert.equal(state.delegations[delegation.id].status, 'interrupted');
});

test('unrelated Agents cannot answer a Delegation question', () => {
  const h = harness();
  const ids = h.setupAgents();
  const third = h.issue('agent.create', { name: 'Agent C', role: 'Observer' }).events[0].payload as { agentId: string };
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review', acceptanceCriteria: 'Return evidence', messageRefs: []
  });
  const state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runId = delegation.runIds[0];
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  const asked = h.issue('delegation.askQuestion', { delegationId: delegation.id, runId, question: 'Need input' }, { type: 'agent', id: ids.agentB });
  const questionId = (asked.events[0].payload as { questionId: string }).questionId;
  assert.throws(
    () => h.issue('delegation.answerQuestion', { questionId, answer: 'Unauthorized' }, { type: 'agent', id: third.agentId }),
    (error: unknown) => error instanceof ApplicationError && error.code === 'permission_denied'
  );
});

test('Core View exposes truthful collaboration, waiting, delivery, and edge semantics', () => {
  const h = harness();
  const ids = h.setupAgents();
  h.issue('delegation.create', {
    sourceAgentId: ids.agentA, targetAgentId: ids.agentB, targetSessionId: ids.sessionB,
    goal: 'Review evidence', acceptanceCriteria: 'Return a cited result', messageRefs: []
  });
  let state = h.orchestrator.state('project_1');
  const delegation = Object.values(state.delegations)[0];
  const runId = delegation.runIds[0];
  h.issue('run.start', { runId }, { type: 'system', id: 'runtime' });
  const asked = h.issue('delegation.askQuestion', {
    delegationId: delegation.id, runId, question: 'Which source?'
  }, { type: 'agent', id: ids.agentB });
  const questionId = (asked.events[0].payload as { questionId: string }).questionId;

  let view = new CoreViewProjector().project(h.orchestrator.state('project_1'));
  assert.equal(view.agents.find(agent => agent.id === ids.agentB)?.status, 'waiting_input');
  assert.equal(view.questions[0].status, 'awaiting_answer');
  assert.deepEqual(view.edges[0], {
    id: delegation.id, kind: 'delegation', sourceAgentId: ids.agentA,
    targetAgentId: ids.agentB, status: 'running', active: true
  });

  h.issue('delegation.answerQuestion', { questionId, answer: 'Signed report' });
  view = new CoreViewProjector().project(h.orchestrator.state('project_1'));
  assert.equal(view.questions[0].status, 'delivering');
  assert.equal(view.agents.find(agent => agent.id === ids.agentB)?.status, 'waiting_input');

  h.issue('run.inputAcknowledged', { runId, questionId }, { type: 'system', id: 'runtime' });
  view = new CoreViewProjector().project(h.orchestrator.state('project_1'));
  assert.equal(view.questions[0].status, 'delivered');
  assert.equal(view.agents.find(agent => agent.id === ids.agentB)?.status, 'working');
});

test('Extension CoreHost preserves external Agent IDs and owns a direct Run lifecycle', () => {
  const host = new CoreHost('workspace:test');
  host.hydrateAgents([{ id: 'legacy-agent', name: 'Existing Agent', role: 'Reviewer' }]);
  let view = host.view();
  assert.deepEqual(view.agents.map(agent => ({ id: agent.id, status: agent.status })), [
    { id: 'legacy-agent', status: 'idle' }
  ]);

  const { runId } = host.submitUserMessage('legacy-agent', 'Inspect the project');
  view = host.view();
  assert.equal(view.runs.find(run => run.id === runId)?.status, 'scheduled');
  assert.equal(view.agents[0].status, 'queued');

  host.startRun(runId);
  assert.equal(host.view().agents[0].status, 'working');
  host.recordAgentMessage('legacy-agent', 'Inspection complete');
  host.succeedRun(runId, 'Inspection complete');
  view = host.view();
  assert.equal(view.runs.find(run => run.id === runId)?.status, 'succeeded');
  assert.equal(view.agents[0].status, 'idle');
});

test('durable CoreHost replay preserves Agent, Session, Message, Run, and terminal state', () => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-canvas-events-'));
  const file = join(directory, 'events-v1.jsonl');
  try {
    const first = new CoreHost('workspace:durable', new FileEventStore(file));
    first.hydrateAgents([{ id: 'stable-agent', name: 'Persistent Agent', role: 'Reviewer' }]);
    const { runId } = first.submitUserMessage('stable-agent', 'Persist this request');
    first.startRun(runId);
    first.recordAgentMessage('stable-agent', 'Persistent result');
    first.succeedRun(runId, 'Persistent result');
    const beforeRestart = first.view();
    const projectionBeforeRestart = first.projection();

    const afterRestart = new CoreHost('workspace:durable', new FileEventStore(file));
    afterRestart.hydrateAgents([{ id: 'stable-agent', name: 'Persistent Agent', role: 'Reviewer' }]);
    assert.deepEqual(afterRestart.view(), beforeRestart);
    assert.deepEqual(afterRestart.projection(), projectionBeforeRestart);
    assert.equal(Object.keys(afterRestart.projection().sessions).length, 1);
    assert.equal(Object.keys(afterRestart.projection().messages).length, 2);
    assert.equal(afterRestart.view().runs[0].status, 'succeeded');
    assert.equal(afterRestart.view().agents[0].id, 'stable-agent');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('durable command receipts preserve idempotency across Event Store restart', () => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-canvas-receipts-'));
  const file = join(directory, 'events-v1.jsonl');
  const command = {
    protocolVersion: 1 as const, commandId: 'stable-command', projectId: 'workspace:receipts',
    issuedAt: '2026-12-01T12:00:00.000Z', actor: { type: 'user' as const, id: 'user' },
    type: 'agent.create', payload: { name: 'One', role: 'Reviewer' }
  };
  try {
    const first = new Orchestrator(new FileEventStore(file), new FixedClock(), new SequenceIds());
    const original = first.handle(command);
    const restarted = new Orchestrator(new FileEventStore(file), new FixedClock(), new SequenceIds());
    const replayed = restarted.handle(command);
    assert.equal(replayed.replayedCommand, true);
    assert.deepEqual(replayed.events, original.events);
    assert.equal(restarted.state(command.projectId).revision, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('durable Event Store fails closed on a corrupt record', () => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-canvas-corrupt-'));
  const file = join(directory, 'events-v1.jsonl');
  try {
    writeFileSync(file, '{not valid json}\n');
    assert.throws(
      () => new FileEventStore(file),
      (error: unknown) => error instanceof ApplicationError && error.code === 'invalid_command'
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

