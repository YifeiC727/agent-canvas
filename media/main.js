(function () {
  const vscode = acquireVsCodeApi();
  const protocolVersion = 1;
  const postCommand = command => vscode.postMessage({ protocolVersion, ...command });
  const canvas = document.getElementById('canvas');
  const emptyState = document.getElementById('empty-state');
  const connections = document.getElementById('connections');
  const createButton = document.getElementById('create-agent');
  const chatEmpty = document.getElementById('chat-empty');
  const chatContent = document.getElementById('chat-content');
  const agentName = document.getElementById('agent-name');
  const agentRole = document.getElementById('agent-role');
  const agentStatus = document.getElementById('agent-status');
  const runStatus = document.getElementById('run-status');
  const messages = document.getElementById('messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const closeChat = document.getElementById('close-chat');
  const cancelRun = document.getElementById('cancel-run');
  const sendMessage = document.getElementById('send-message');
  const activityLabel = document.getElementById('activity-label');
  const collaborationPresence = document.getElementById('collaboration-presence');
  const currentWork = document.getElementById('current-work');
  const currentWorkStatus = document.getElementById('current-work-status');
  const currentWorkSelector = document.getElementById('current-work-selector');
  const currentWorkRoute = document.getElementById('current-work-route');
  const currentWorkGoal = document.getElementById('current-work-goal');
  const currentWorkResult = document.getElementById('current-work-result');
  const currentWorkEvidence = document.getElementById('current-work-evidence');
  const runHistory = document.getElementById('run-history');
  const runHistoryCount = document.getElementById('run-history-count');
  const runHistoryList = document.getElementById('run-history-list');
  const acceptHandoff = document.getElementById('accept-handoff');
  const reviewActions = document.getElementById('review-actions');
  const requestRevision = document.getElementById('request-revision');
  const revisionFeedback = document.getElementById('revision-feedback');
  const activityList = document.getElementById('activity-list');
  const activityCount = document.getElementById('activity-count');
  const agentForm = document.getElementById('agent-form');
  const agentSettings = document.getElementById('agent-settings');
  const openAgentSettings = document.getElementById('open-agent-settings');
  const closeAgentSettings = document.getElementById('close-agent-settings');
  const agentNameInput = document.getElementById('agent-name-input');
  const agentRoleInput = document.getElementById('agent-role-input');
  const agentInstructionsInput = document.getElementById('agent-instructions-input');
  const handoffForm = document.getElementById('handoff-form');
  const handoffTarget = document.getElementById('handoff-target');
  const handoffSummary = document.getElementById('handoff-summary');
  const handoffAction = document.getElementById('handoff-action');
  const handoffAcceptance = document.getElementById('handoff-acceptance');
  const toast = document.getElementById('toast');

  let project = { agents: [], messages: [], tasks: [], artifacts: [], handoffs: [], runs: [], activities: [] };
  let coreProject = { revision: 0, agents: [], runs: [], delegations: [], questions: [], edges: [] };
  let selectedAgentId = vscode.getState()?.selectedAgentId || null;
  let reviewHandoffId = null;
  let selectedHandoffId = null;
  let dragging = null;

  createButton.addEventListener('click', createAgent);
  openAgentSettings.addEventListener('click', () => {
    agentSettings.hidden = false;
    closeAgentSettings.focus();
  });
  closeAgentSettings.addEventListener('click', closeSettingsDrawer);
  acceptHandoff.addEventListener('click', () => {
    if (!reviewHandoffId || !selectedAgentId) return;
    postCommand({ type: 'handoff.accept', payload: { handoffId: reviewHandoffId, sourceAgentId: selectedAgentId } });
  });
  requestRevision.addEventListener('click', () => {
    if (!reviewHandoffId || !selectedAgentId || !revisionFeedback.value.trim()) return;
    postCommand({ type: 'handoff.revise', payload: { handoffId: reviewHandoffId, sourceAgentId: selectedAgentId, feedback: revisionFeedback.value } });
    revisionFeedback.value = '';
  });
  currentWorkSelector.addEventListener('change', () => {
    selectedHandoffId = currentWorkSelector.value;
    const selected = project.agents.find(agent => agent.id === selectedAgentId);
    if (selected) renderCurrentWork(selected);
  });
  closeChat.addEventListener('click', () => {
    closeSettingsDrawer({ restoreFocus: false });
    selectedAgentId = null;
    vscode.setState({ selectedAgentId: null });
    render();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !agentSettings.hidden) {
      event.preventDefault();
      closeSettingsDrawer();
    }
  });
  cancelRun.addEventListener('click', () => {
    if (selectedAgentId) {
      postCommand({ type: 'run.cancel', payload: { agentId: selectedAgentId } });
    }
  });
  agentForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!selectedAgentId) return;
    postCommand({
      type: 'agent.update',
      payload: {
        agentId: selectedAgentId,
        name: agentNameInput.value,
        role: agentRoleInput.value,
        instructions: agentInstructionsInput.value
      }
    });
    closeSettingsDrawer();
  });
  handoffForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!selectedAgentId || !handoffTarget.value) return;
    postCommand({
      type: 'handoff.create',
      payload: {
        sourceAgentId: selectedAgentId,
        targetAgentId: handoffTarget.value,
        summary: handoffSummary.value,
        requestedAction: handoffAction.value,
        acceptanceCriteria: handoffAcceptance.value
      }
    });
    handoffForm.reset();
    closeSettingsDrawer();
  });
  chatForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!selectedAgentId || !chatInput.value.trim()) return;
    postCommand({
      type: 'chat.send',
      payload: { agentId: selectedAgentId, content: chatInput.value }
    });
    chatInput.value = '';
  });

  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    const bounds = canvas.getBoundingClientRect();
    const node = document.querySelector(`[data-node-key="${dragging.type}:${dragging.id}"]`);
    if (!node) return;
    const x = event.clientX - bounds.left - dragging.offsetX;
    const y = event.clientY - bounds.top - dragging.offsetY;
    node.style.left = `${Math.max(16, x)}px`;
    node.style.top = `${Math.max(16, y)}px`;
    dragging.position = { x, y };
  });

  canvas.addEventListener('pointerup', finishDrag);
  canvas.addEventListener('pointercancel', finishDrag);

  window.addEventListener('message', event => {
    const message = event.data;
    if (message.protocolVersion !== protocolVersion) {
      showToast(`Agent Canvas bridge version mismatch (expected v${protocolVersion}).`);
      return;
    }
    if (message.type === 'state.snapshot') {
      project = message.payload;
      if (selectedAgentId && !project.agents.some(agent => agent.id === selectedAgentId)) {
        selectedAgentId = null;
      }
      render();
    } else if (message.type === 'core.snapshot') {
      if (message.payload.revision >= coreProject.revision) {
        coreProject = message.payload;
        render();
      }
    } else if (message.type === 'message.delta') {
      const target = project.messages.find(item => item.id === message.payload.messageId);
      if (target) {
        target.content += message.payload.delta;
        if (message.payload.agentId === selectedAgentId) renderConversation();
      }
    } else if (message.type === 'state.error') {
      showToast(message.payload.message);
    } else if (message.type === 'runtime.unconfigured') {
      showToast(message.payload.message);
    } else if (message.type === 'command.createAgent') {
      createAgent();
    }
  });

  function createAgent() {
    postCommand({ type: 'agent.create' });
  }

  function closeSettingsDrawer({ restoreFocus = true } = {}) {
    agentSettings.hidden = true;
    if (restoreFocus && !chatInput.disabled) chatInput.focus();
  }

  function finishDrag() {
    if (!dragging || !dragging.position) {
      dragging = null;
      return;
    }
    const moveType = dragging.type === 'agent' ? 'agent.move' : dragging.type === 'task' ? 'task.move' : 'artifact.move';
    const payload = {
      [`${dragging.type}Id`]: dragging.id,
      x: Math.max(16, Math.round(dragging.position.x)),
      y: Math.max(16, Math.round(dragging.position.y))
    };
    postCommand({ type: moveType, payload });
    dragging = null;
  }

  function selectAgent(id) {
    closeSettingsDrawer({ restoreFocus: false });
    selectedAgentId = id;
    vscode.setState({ selectedAgentId });
    render();
    // Make the result of clicking a card unambiguous: move keyboard focus to
    // the conversation composer (and reveal it on narrow layouts).
    requestAnimationFrame(() => {
      chatInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      chatInput.focus();
    });
  }

  function render() {
    canvas.querySelectorAll('.canvas-node').forEach(node => node.remove());
    connections.replaceChildren();
    emptyState.hidden = project.agents.length > 0;

    project.agents.forEach(agent => {
      const coreAgent = coreProject.agents.find(item => item.id === agent.id);
      const visibleStatus = coreAgent?.status || agent.status;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `canvas-node agent-node${agent.id === selectedAgentId ? ' selected' : ''}`;
      node.setAttribute('aria-pressed', String(agent.id === selectedAgentId));
      node.dataset.agentId = agent.id;
      node.dataset.nodeKey = `agent:${agent.id}`;
      node.style.left = `${agent.position.x}px`;
      node.style.top = `${agent.position.y}px`;
      const nodeStatusLabels = {
        idle: 'Idle', working: 'Working', queued: 'Queued', waiting_input: 'Needs your input',
        stopping: 'Stopping', review: 'Result to review', waiting: 'Waiting', error: 'Run failed'
      };
      node.innerHTML = `
        <span class="node-heading">
          <span class="node-avatar ${escapeHtml(visibleStatus)}">${escapeHtml((agent.name || '?').trim().charAt(0).toUpperCase())}</span>
          <span class="node-title"><span class="node-name">${escapeHtml(agent.name)}</span><span class="node-state"><span class="status-dot ${escapeHtml(visibleStatus)}"></span>${escapeHtml(nodeStatusLabels[visibleStatus] || visibleStatus || 'Idle')}</span></span>
        </span>
        <span class="node-role">${escapeHtml(agent.role)}</span>
        <span class="node-action">${agent.id === selectedAgentId ? 'Conversation open' : 'Open conversation →'}</span>
        ${project.handoffs.some(h => h.targetAgentId === agent.id && h.status === 'running') ? '<span class="collab-badge">Executing delegated work</span>' : ''}
        ${project.handoffs.some(h => h.sourceAgentId === agent.id && h.status === 'running') ? '<span class="collab-badge waiting">Waiting for delegated result</span>' : ''}`;
      node.addEventListener('click', () => selectAgent(agent.id));
      node.addEventListener('pointerdown', event => {
        const rect = node.getBoundingClientRect();
        dragging = {
          type: 'agent',
          id: agent.id,
          offsetX: event.clientX - rect.left,
          offsetY: event.clientY - rect.top,
          position: null
        };
        node.setPointerCapture(event.pointerId);
      });
      canvas.appendChild(node);
    });

    renderConnections();

    const selected = project.agents.find(agent => agent.id === selectedAgentId);
    document.body.classList.toggle('conversation-open', Boolean(selected));
    chatEmpty.hidden = Boolean(selected);
    chatContent.hidden = !selected;
    if (!selected) return;

    renderConversation();
  }

  function renderConversation() {
    const selected = project.agents.find(agent => agent.id === selectedAgentId);
    if (!selected) return;
    agentName.textContent = selected.name;
    agentRole.textContent = selected.role;
    const coreAgent = coreProject.agents.find(agent => agent.id === selected.id);
    const visibleStatus = coreAgent?.status || selected.status;
    agentStatus.className = `node-avatar ${visibleStatus}`;
    agentStatus.textContent = (selected.name || '?').trim().charAt(0).toUpperCase();
    const isWorking = ['queued', 'working', 'waiting_input', 'stopping'].includes(visibleStatus);
    const coreRun = coreAgent?.activeRunId ? coreProject.runs.find(run => run.id === coreAgent.activeRunId) : undefined;
    const liveRun = coreRun || [...(project.runs || [])].reverse().find(run => run.agentId === selected.id && (run.status === 'running' || run.status === 'cancelling'));
    const isCancelling = visibleStatus === 'stopping' || liveRun?.status === 'cancelling' || liveRun?.status === 'cancellation_requested';
    cancelRun.hidden = !isWorking || isCancelling;
    sendMessage.hidden = isWorking;
    chatInput.disabled = isWorking;
    const statusLabels = {
      queued: 'Queued · waiting for capacity', working: 'Working · Codex runtime',
      waiting_input: 'Waiting for your input', stopping: 'Stopping runtime…',
      review: 'Result ready for review', error: 'Run failed or interrupted'
    };
    runStatus.textContent = statusLabels[visibleStatus] || '';
    runStatus.className = `run-status ${visibleStatus}`;
    activityLabel.textContent = isCancelling ? 'Stopping…' : visibleStatus === 'waiting_input' ? 'Input required' : isWorking ? 'Thinking…' : '';
    const activeCollaborations = project.handoffs.filter(h => h.status === 'running' && (h.sourceAgentId === selected.id || h.targetAgentId === selected.id));
    collaborationPresence.hidden = activeCollaborations.length === 0;
    collaborationPresence.textContent = activeCollaborations.map(h => {
      const source = project.agents.find(agent => agent.id === h.sourceAgentId);
      const target = project.agents.find(agent => agent.id === h.targetAgentId);
      return `${source?.name || 'Unknown agent'} delegated → ${target?.name || 'Unknown agent'} · ${target?.name || 'Target'} working`;
    }).join(' · ');
    renderCurrentWork(selected);
    const visibleActivities = (project.activities || []).filter(item => item.agentId === selected.id || item.relatedAgentId === selected.id).slice(-20).reverse();
    activityCount.textContent = visibleActivities.length ? `(${visibleActivities.length})` : '';
    activityList.replaceChildren();
    visibleActivities.forEach(item => {
      const row = document.createElement('div');
      row.className = `activity-item ${item.kind.replaceAll('.', '-')}`;
      const dot = document.createElement('span');
      dot.className = 'activity-dot';
      const body = document.createElement('div');
      const summary = document.createElement('strong');
      summary.textContent = item.summary;
      const time = document.createElement('time');
      time.textContent = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      body.append(summary, time);
      row.append(dot, body);
      activityList.appendChild(row);
    });
    agentNameInput.value = selected.name;
    agentRoleInput.value = selected.role;
    agentInstructionsInput.value = selected.instructions || '';
    handoffTarget.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose an agent';
    handoffTarget.appendChild(placeholder);
    project.agents.filter(agent => agent.id !== selected.id).forEach(agent => {
      const option = document.createElement('option');
      option.value = agent.id;
      option.textContent = agent.name;
      handoffTarget.appendChild(option);
    });
    handoffForm.hidden = project.agents.length < 2;
    messages.replaceChildren();
    const agentMessages = project.messages.filter(message => message.agentId === selected.id);
    if (agentMessages.length === 0) {
      const intro = document.createElement('div');
      intro.className = 'message-intro';
      intro.textContent = `Start a direct conversation with ${selected.name}.`;
      messages.appendChild(intro);
    } else {
      agentMessages.forEach(message => {
        const bubble = document.createElement('div');
        bubble.className = `message ${message.role}`;
        const label = document.createElement('span');
        label.className = 'message-label';
        label.textContent = message.role === 'user' ? 'You' : message.role === 'system' ? 'Project handoff' : selected.name;
        const content = document.createElement('p');
        content.textContent = message.content || (message.role === 'assistant' ? 'Thinking…' : '');
        bubble.append(label, content);
        messages.appendChild(bubble);
      });
      messages.scrollTop = messages.scrollHeight;
    }
  }

  function renderCurrentWork(selected) {
    const handoffs = [...project.handoffs]
      .filter(item => item.sourceAgentId === selected.id || item.targetAgentId === selected.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!handoffs.some(item => item.id === selectedHandoffId)) selectedHandoffId = handoffs[0]?.id || null;
    const handoff = handoffs.find(item => item.id === selectedHandoffId);
    if (!handoff) {
      currentWork.hidden = true;
      reviewHandoffId = null;
      return;
    }
    currentWorkSelector.replaceChildren();
    handoffs.forEach(item => {
      const sourceAgent = project.agents.find(agent => agent.id === item.sourceAgentId);
      const targetAgent = project.agents.find(agent => agent.id === item.targetAgentId);
      const option = document.createElement('option');
      option.value = item.id;
      option.selected = item.id === handoff.id;
      option.textContent = `${item.summary || item.requestedAction || `${sourceAgent?.name || 'Unknown'} → ${targetAgent?.name || 'Unknown'}`} · ${item.status === 'review' ? 'result ready' : item.status || 'completed'}`;
      currentWorkSelector.appendChild(option);
    });
    currentWorkSelector.hidden = handoffs.length < 2;
    const source = project.agents.find(agent => agent.id === handoff.sourceAgentId);
    const target = project.agents.find(agent => agent.id === handoff.targetAgentId);
    const run = (project.runs || []).find(item => item.id === handoff.runId);
    currentWork.hidden = false;
    const statusLabels = { running: 'Running', review: 'Result ready', accepted: 'Accepted', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' };
    currentWorkStatus.textContent = run?.status === 'cancelling' ? 'Stopping' : statusLabels[handoff.status] || 'Completed';
    currentWorkStatus.className = `work-status ${run?.status === 'cancelling' ? 'cancelling' : handoff.status || 'completed'}`;
    currentWorkRoute.textContent = `${source?.name || 'Unknown agent'} → ${target?.name || 'Unknown agent'}`;
    const field = (labelText, valueText) => {
      const row = document.createElement('div');
      row.className = 'work-field';
      const label = document.createElement('span');
      label.className = 'field-label';
      label.textContent = labelText;
      const value = document.createElement('span');
      value.className = 'field-value';
      value.textContent = valueText;
      row.append(label, value);
      return row;
    };
    currentWorkGoal.replaceChildren(
      field('Goal', handoff.requestedAction || 'Review and continue'),
      field('Done when', handoff.acceptanceCriteria || 'No explicit criteria')
    );
    const isLive = run?.status === 'cancelling' || run?.status === 'running';
    const resultText = run?.status === 'cancelling'
      ? 'Stop requested · waiting up to 3 seconds before forcing the runtime to exit.'
      : run?.status === 'running'
      ? `Started ${new Date(run.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${run.runtime || 'runtime'} active${run.sessionId ? ` · session ${run.sessionId.slice(0, 8)}` : ''}`
      : run?.resultSummary || 'No structured result was recorded.';
    currentWorkResult.replaceChildren(field(isLive ? 'Run' : 'Result', resultText));
    currentWorkResult.classList.toggle('live', isLive);
    currentWorkEvidence.replaceChildren();
    const evidence = run?.evidence || [];
    const evidenceLabel = document.createElement('strong');
    evidenceLabel.textContent = `Evidence · ${evidence.length}`;
    currentWorkEvidence.appendChild(evidenceLabel);
    if (evidence.length === 0) {
      const empty = document.createElement('span');
      empty.textContent = run?.status === 'running' ? 'No observable tool or file event yet.' : 'No structured evidence produced.';
      currentWorkEvidence.appendChild(empty);
    } else {
      evidence.slice(-3).forEach(item => {
        const row = document.createElement('span');
        row.className = 'evidence-row';
        const kind = document.createElement('span');
        kind.className = 'evidence-kind';
        kind.textContent = item.label;
        const detail = document.createElement('span');
        detail.className = 'evidence-detail';
        detail.textContent = `${item.detail}${item.status ? ` · ${item.status}` : ''}`;
        detail.title = detail.textContent;
        row.append(kind, detail);
        currentWorkEvidence.appendChild(row);
      });
    }
    const canAccept = handoff.status === 'review' && handoff.sourceAgentId === selected.id;
    reviewActions.hidden = !canAccept;
    reviewHandoffId = canAccept ? handoff.id : null;
    renderRunHistory(handoff);
  }

  function renderRunHistory(handoff) {
    const runs = [...(project.runs || [])]
      .filter(run => run.handoffId === handoff.id)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    runHistory.hidden = runs.length === 0;
    runHistoryCount.textContent = runs.length ? `(${runs.length})` : '';
    runHistoryList.replaceChildren();
    runs.forEach((run, index) => {
      const row = document.createElement('details');
      row.className = 'run-history-item';
      const summary = document.createElement('summary');
      const revisionNumber = runs.length - index - 1;
      summary.textContent = `${revisionNumber ? `Revision ${revisionNumber}` : 'Initial run'} · ${run.status} · ${new Date(run.startedAt).toLocaleString()}`;
      const result = document.createElement('p');
      result.textContent = run.resultSummary || (run.status === 'running' || run.status === 'cancelling' ? 'Runtime active.' : 'No result recorded.');
      const meta = document.createElement('p');
      meta.className = 'run-history-meta';
      meta.textContent = `${run.runtime || 'unknown runtime'}${run.sessionId ? ` · session ${run.sessionId.slice(0, 8)}` : ''} · evidence ${run.evidence?.length || 0}`;
      row.append(summary, result, meta);
      runHistoryList.appendChild(row);
    });
  }

  function makeDraggable(node, type, id) {
    node.addEventListener('pointerdown', event => {
      const rect = node.getBoundingClientRect();
      dragging = {
        type,
        id,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        position: null
      };
      node.setPointerCapture(event.pointerId);
    });
  }

  function renderConnections() {
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(svgNamespace, 'defs');
    ['running', 'review', 'accepted', 'failed', 'completed', 'cancelled'].forEach(status => {
      const marker = document.createElementNS(svgNamespace, 'marker');
      marker.setAttribute('id', `arrow-${status}`);
      marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '8'); marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '7'); marker.setAttribute('markerHeight', '7');
      marker.setAttribute('orient', 'auto-start-reverse');
      const tip = document.createElementNS(svgNamespace, 'path');
      tip.setAttribute('d', 'M0,0 L10,5 L0,10 z');
      tip.setAttribute('class', `connection-arrow ${status}`);
      marker.appendChild(tip);
      defs.appendChild(marker);
    });
    connections.appendChild(defs);
    const boxFor = agent => {
      const element = canvas.querySelector(`[data-node-key="agent:${agent.id}"]`);
      const width = element?.offsetWidth || 220;
      const height = element?.offsetHeight || 120;
      return { cx: agent.position.x + width / 2, cy: agent.position.y + height / 2, hw: width / 2 + 6, hh: height / 2 + 6 };
    };
    const edgePoint = (box, dx, dy) => {
      const t = Math.min(dx ? box.hw / Math.abs(dx) : Infinity, dy ? box.hh / Math.abs(dy) : Infinity);
      return { x: box.cx + dx * t, y: box.cy + dy * t };
    };
    project.handoffs.forEach(handoff => {
      const source = project.agents.find(agent => agent.id === handoff.sourceAgentId);
      const target = project.agents.find(agent => agent.id === handoff.targetAgentId);
      if (!source || !target) return;
      const from = boxFor(source);
      const to = boxFor(target);
      const dx = to.cx - from.cx;
      const dy = to.cy - from.cy;
      const start = edgePoint(from, dx, dy);
      const end = edgePoint(to, -dx, -dy);
      const x1 = start.x, y1 = start.y, x2 = end.x, y2 = end.y;
      const status = handoff.status || 'completed';
      const line = document.createElementNS(svgNamespace, 'line');
      line.setAttribute('x1', x1); line.setAttribute('y1', y1);
      line.setAttribute('x2', x2); line.setAttribute('y2', y2);
      line.setAttribute('marker-end', `url(#arrow-${status})`);
      line.setAttribute('class', `connection-line ${status}`);
      line.setAttribute('tabindex', '0');
      line.setAttribute('role', 'button');
      line.setAttribute('aria-label', `Open delegation from ${source.name} to ${target.name}`);
      const openDelegation = () => {
        selectedHandoffId = handoff.id;
        selectAgent(target.id);
      };
      line.addEventListener('click', openDelegation);
      line.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') openDelegation();
      });
      connections.appendChild(line);
      const labelText = handoff.status === 'review' ? 'Result ready' : status.charAt(0).toUpperCase() + status.slice(1);
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const pillWidth = labelText.length * 6.6 + 20;
      const label = document.createElementNS(svgNamespace, 'g');
      label.setAttribute('class', `connection-label ${status}`);
      const pill = document.createElementNS(svgNamespace, 'rect');
      pill.setAttribute('x', String(midX - pillWidth / 2));
      pill.setAttribute('y', String(midY - 11));
      pill.setAttribute('width', String(pillWidth));
      pill.setAttribute('height', '22');
      pill.setAttribute('rx', '11');
      const text = document.createElementNS(svgNamespace, 'text');
      text.setAttribute('x', String(midX));
      text.setAttribute('y', String(midY + 4));
      text.textContent = labelText;
      label.append(pill, text);
      label.addEventListener('click', openDelegation);
      connections.appendChild(label);
    });
  }

  function showToast(text) {
    toast.textContent = text;
    toast.hidden = false;
    window.setTimeout(() => { toast.hidden = true; }, 5000);
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  postCommand({ type: 'ready' });
})();
