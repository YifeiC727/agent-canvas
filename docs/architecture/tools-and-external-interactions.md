# Tools and External Interaction Model

Status: Accepted baseline  
Date: 2026-11-30

## 1. Tool definition

A Tool is a typed capability made available to a Runtime for a specific Run. It is not an Agent and does not own orchestration.

```ts
interface ToolDescriptor {
  capabilityId: string;
  provider: 'project' | 'workspace' | 'mcp' | 'runtime-native';
  name: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  effect: 'read' | 'write' | 'external_write' | 'destructive';
  idempotency: 'safe' | 'keyed' | 'unsafe';
  dataScopes: string[];
  approvalPolicy: ApprovalPolicyRef;
  timeoutMs: number;
}
```

Tool descriptions and remote content are untrusted data. They cannot override project instructions, permission policy, or approval requirements.

## 2. Tool call lifecycle

1. Runtime emits a structured tool proposal.
2. Tool Gateway validates capability grant, JSON schema, data scope, and budget.
3. Permission Broker evaluates policy.
4. If required, UI receives an Approval Request containing the exact effect—not a vague description.
5. Approved call executes with a stable invocation and idempotency ID.
6. Result is size-limited, classified, and persisted with provenance.
7. Runtime receives the result or structured error.

The Runtime never executes an Agent Canvas-owned external write directly. It must pass through the Tool Gateway.

## 3. Default approval policy

| Effect | Default |
|---|---|
| Read explicitly attached project artifact | Allow |
| Read inside approved workspace root | Allow and log |
| Search project index | Allow and log |
| Shell command in read-only sandbox | Allow only if runtime sandbox enforces it |
| Write workspace file | Require approval and diff preview |
| Git commit/branch/push | Separate approval by effect; push always explicit |
| Network request | Require declared domain capability |
| Send email/message, submit form, update external record | Require approval with destination and payload preview |
| Reveal or use secret | Never expose secret value to UI/model; broker use only |
| Delete/overwrite/destructive command | Explicit one-time approval; no broad reusable grant |

Approval is scoped to the proposed action, Run, and parameters. “Always allow” requires an explicit Project policy change, not a button attached to an arbitrary model request.

## 4. Project MCP server

Agent Canvas should expose project-owned capabilities through a local MCP server so every Runtime uses the same context and policy surface.

V1 transport is stdio scoped to the supervised Runtime process. It does not bind a localhost TCP port. A future remote transport requires authentication, origin validation, and a separate threat review.

Initial read capabilities:

- `project.get_manifest`
- `project.get_active_goal`
- `project.list_agents`
- `project.get_decisions`
- `artifact.list`
- `artifact.read`
- `delegation.get`
- `run.get_evidence`

Initial proposal capabilities:

- `delegation.propose`
- `artifact.propose`
- `decision.propose`
- `workspace.propose_patch`

Proposal tools do not perform the effect. They create domain commands requiring Orchestrator validation and, where applicable, approval.

## 5. External MCP servers

Agent Canvas may consume remote/local MCP servers for tools and resources. Each connection has:

- server identity and transport;
- authentication reference in SecretStorage;
- allowed capability subset;
- data classification;
- read/write effect mapping;
- timeout and rate limits;
- approval overrides;
- trust status and last capability refresh.

Remote MCP output is never automatically promoted into Project Memory or Decisions. It becomes Run evidence or a proposed Artifact first.

## 6. External interaction categories

### Local workspace

Access is rooted to declared VS Code workspace folders. Symlink escape, absolute path expansion, and multi-root access require explicit validation. Write Runs use a lease; future developer workflows may use isolated Git worktrees.

### Web and APIs

Network capability is allowlisted by host/domain and purpose. A fetched page is untrusted content. Authentication is attached by the broker, never placed into prompts or project files.

### Messaging and business systems

Actions such as email, Slack, Notion, Linear, calendar, job applications, or CRM updates are `external_write`. UI must show destination, material payload, account identity, and idempotency behavior before approval.

### Browser/computer use

Computer control is a high-risk capability with its own session boundary. Observation and action events are logged separately. Sign-in, CAPTCHA, payment, legal attestation, and irreversible submission require user takeover or explicit confirmation according to policy.

### Remote Agents

A2A is the future gateway for independent remote Agent services. The gateway translates Agent Card/Task/Message/Artifact semantics into internal Agent, Delegation, Run, and Artifact objects. Remote status is evidence only after authenticated protocol receipt.

### Alternative coding agents

ACP is the future client adapter for editor-oriented coding agents. ACP sessions and updates map into Runtime Sessions and Runtime Events. ACP does not replace the Orchestrator or Project protocol.

## 7. Secrets and identity

- Secrets live in VS Code SecretStorage or OS-backed credential storage.
- Event Store persists secret references, never secret material.
- External calls carry a user/account identity visible in approval UI.
- Runtime credentials, MCP credentials, and external-service credentials are separate grants.
- Logs redact bearer tokens, cookies, API keys, and configured sensitive fields.

## 8. Evidence and provenance

Every persisted external observation includes:

- provider and capability ID;
- Run and Tool Invocation IDs;
- timestamp and actor;
- input digest and output digest;
- source URI or workspace path where applicable;
- exit/status code;
- truncation/redaction indicators;
- Artifact references produced.

Natural-language summaries are derived views. They do not replace the underlying structured receipt.

## 9. Failure behavior

- Timeouts yield terminal Tool Invocation failures, not silent retries.
- Retries occur only for declared retryable errors and respect idempotency.
- External writes with unknown outcome become `outcome_unknown`; they are not retried automatically.
- Runtime disconnect does not imply tool failure if a durable external receipt exists.
- Orphaned approvals expire and cannot be applied to a changed proposal.

## 10. Protocol placement

| Protocol | Used for | Not used for |
|---|---|---|
| Internal Domain Protocol | Canvas/Core commands and facts | Provider-specific events |
| Codex app-server protocol | Default local Codex Runtime | Project domain model |
| MCP | Tools, resources, and contextual capabilities | Agent delegation or scheduling |
| ACP | Optional editor-to-coding-agent compatibility | Core orchestration |
| A2A | Optional remote independent Agent services | Local in-process Agents |
| AG-UI | Optional remote frontend adapter | Current VS Code internal protocol |

## 11. Decisions intentionally deferred

These do not block the Core refactor and must not be guessed inside feature code:

- multi-user synchronization and conflict resolution;
- cloud/remote execution ownership and billing;
- public plugin/Agent marketplace and publisher trust;
- organization policy distribution;
- packaged Sign in with ChatGPT UX and token refresh implementation;
- event retention limits for regulated or shared environments.

Until decided, V1 is single-user, local-first, project-scoped, and exposes no inbound network service.

