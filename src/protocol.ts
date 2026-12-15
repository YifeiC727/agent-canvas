export type AgentStatus = 'idle' | 'working' | 'waiting' | 'error';

export interface CanvasAgent {
  id: string;
  name: string;
  role: string;
  instructions: string;
  runtimeSessionId?: string;
  status: AgentStatus;
  position: { x: number; y: number };
}

export interface ChatMessage {
  id: string;
  agentId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface CanvasTask {
  id: string;
  title: string;
  description: string;
  status: 'todo' | 'in-progress' | 'done';
  assigneeAgentId?: string;
  position: { x: number; y: number };
}

export interface CanvasArtifact {
  id: string;
  title: string;
  kind: 'file' | 'note' | 'url';
  reference: string;
  position: { x: number; y: number };
}

export interface Handoff {
  id: string;
  sourceAgentId: string;
  targetAgentId: string;
  summary: string;
  requestedAction: string;
  acceptanceCriteria?: string;
  revisionCount?: number;
  status?: 'running' | 'review' | 'accepted' | 'completed' | 'failed' | 'cancelled';
  runId?: string;
  createdAt: string;
}

export interface AgentRun {
  id: string;
  agentId: string;
  handoffId?: string;
  triggeredByAgentId?: string;
  runtime: string;
  sessionId?: string;
  input: string;
  status: 'running' | 'cancelling' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  startedAt: string;
  endedAt?: string;
  resultSummary?: string;
  evidence: RunEvidence[];
}

export interface RunEvidence {
  id: string;
  kind: 'command' | 'file-change' | 'tool';
  label: string;
  detail: string;
  status?: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  agentId: string;
  relatedAgentId?: string;
  handoffId?: string;
  runId?: string;
  kind: 'run.started' | 'run.evidence' | 'run.cancelling' | 'run.completed' | 'run.failed' | 'run.cancelled' | 'delegation.started' | 'delegation.result_ready' | 'delegation.accepted' | 'delegation.completed' | 'delegation.failed';
  summary: string;
  createdAt: string;
}

export interface ProjectState {
  schemaVersion: 4;
  agents: CanvasAgent[];
  messages: ChatMessage[];
  tasks: CanvasTask[];
  artifacts: CanvasArtifact[];
  handoffs: Handoff[];
  runs: AgentRun[];
  activities: ActivityEvent[];
  updatedAt: string;
}

export const BRIDGE_PROTOCOL_VERSION = 1 as const;

type UiCommandBody =
  | { type: 'ready' }
  | { type: 'agent.create'; payload?: { name?: string; role?: string } }
  | { type: 'project.createStarterTeam' }
  | { type: 'project.initializeMemory' }
  | { type: 'agent.update'; payload: { agentId: string; name: string; role: string; instructions: string } }
  | { type: 'agent.select'; payload: { agentId: string } }
  | { type: 'agent.move'; payload: { agentId: string; x: number; y: number } }
  | { type: 'task.create'; payload?: { title?: string } }
  | { type: 'task.move'; payload: { taskId: string; x: number; y: number } }
  | { type: 'artifact.create'; payload?: { title?: string; reference?: string } }
  | { type: 'artifact.move'; payload: { artifactId: string; x: number; y: number } }
  | { type: 'handoff.create'; payload: { sourceAgentId: string; targetAgentId: string; summary: string; requestedAction: string; acceptanceCriteria: string } }
  | { type: 'handoff.accept'; payload: { handoffId: string; sourceAgentId: string } }
  | { type: 'handoff.revise'; payload: { handoffId: string; sourceAgentId: string; feedback: string } }
  | { type: 'chat.send'; payload: { agentId: string; content: string } }
  | { type: 'run.cancel'; payload: { agentId: string } }
  | { type: 'settings.openApiKey' };

export type UiCommand = UiCommandBody & { protocolVersion: typeof BRIDGE_PROTOCOL_VERSION };

export type HostEventBody =
  | { type: 'state.snapshot'; payload: ProjectState }
  | { type: 'core.snapshot'; payload: import('../packages/presentation/src').CoreProjectViewV1 }
  | { type: 'message.delta'; payload: { agentId: string; messageId: string; delta: string } }
  | { type: 'runtime.unconfigured'; payload: { message: string } }
  | { type: 'state.error'; payload: { message: string } }
  | { type: 'command.createAgent' };

export type HostEvent = HostEventBody & { protocolVersion: typeof BRIDGE_PROTOCOL_VERSION };

export function isUiCommand(value: unknown): value is UiCommand {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { type?: unknown; protocolVersion?: unknown };
  if (candidate.protocolVersion !== BRIDGE_PROTOCOL_VERSION) return false;
  const type = candidate.type;
  if (typeof type !== 'string') return false;
  const payload = (candidate as { payload?: unknown }).payload;
  const objectPayload = payload && typeof payload === 'object' ? payload as Record<string, unknown> : undefined;
  const strings = (...fields: string[]) => Boolean(objectPayload && fields.every(field => typeof objectPayload[field] === 'string'));
  const finiteNumbers = (...fields: string[]) => Boolean(objectPayload && fields.every(field => typeof objectPayload[field] === 'number' && Number.isFinite(objectPayload[field])));
  switch (type) {
    case 'ready':
    case 'project.createStarterTeam':
    case 'project.initializeMemory':
    case 'settings.openApiKey':
      return payload === undefined;
    case 'agent.create':
    case 'task.create':
    case 'artifact.create':
      return payload === undefined || Boolean(objectPayload);
    case 'agent.update':
      return strings('agentId', 'name', 'role', 'instructions');
    case 'agent.select':
    case 'run.cancel':
      return strings('agentId');
    case 'agent.move':
      return strings('agentId') && finiteNumbers('x', 'y');
    case 'task.move':
      return strings('taskId') && finiteNumbers('x', 'y');
    case 'artifact.move':
      return strings('artifactId') && finiteNumbers('x', 'y');
    case 'handoff.create':
      return strings('sourceAgentId', 'targetAgentId', 'summary', 'requestedAction', 'acceptanceCriteria');
    case 'handoff.accept':
      return strings('handoffId', 'sourceAgentId');
    case 'handoff.revise':
      return strings('handoffId', 'sourceAgentId', 'feedback');
    case 'chat.send':
      return strings('agentId', 'content');
    default:
      return false;
  }
}
