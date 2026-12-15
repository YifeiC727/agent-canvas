# Agent Canvas Use-Case Catalog

Status: product logic source of truth for v1  
Related model: `task-artifact-and-graph-model.md`

## 1. Why cases are the planning unit

Agent Canvas is complete only when a user intention travels through domain state, Runtime behavior, information policy, Canvas projection, failure handling, and a terminal outcome. Components and cards are not independently valuable.

The v1 product has eight core cases and three deferred/secondary cases.

## 2. Core cases

### C1 — Direct conversation with one Agent

**Intent:** ask a selected specialist to work without involving another Agent.  
**Trigger:** user sends a message in that Agent's Session.  
**Objects:** Agent, Session, user Message, Run, Agent Message/activity.  
**Logic:** validate Session → compile only authorized Project plus Session context → schedule one Run → stream observable activity → persist response and terminal Run.  
**Canvas:** selected Agent changes `Idle → Queued → Working → Completed/Failed/Stopped`; no collaboration edge appears.  
**Terminal handling:** messages and Run remain in history; another message creates a new Run, not a new Task.

### C2 — User-created delegation

**Intent:** explicitly ask Agent B to perform work originating from Agent A or the user.  
**Trigger:** user chooses target, goal, acceptance criteria, and references.  
**Objects:** Delegation, scoped Message/Artifact references, target Session, Run attempt.  
**Logic:** validate target and scopes → persist Delegation → compile Handoff Packet → schedule target Run.  
**Canvas:** directional active edge requester/source → target; selecting it opens the real Delegation.  
**Terminal handling:** result is `result_ready`, never implicitly accepted; user/source accepts, requests revision, or cancels.

**Missing-context branch:** target Runtime emits a structured question → active Run becomes `waiting_input` → only user/source Agent may answer → answer is persisted and appended to the Handoff Packet while the Run remains waiting → Runtime acknowledges answer delivery → the same attempt resumes. Delivery failure becomes a visible `interrupted` state; a later recovery may create a linked new attempt.

### C3 — Agent-proposed delegation

**Intent:** let an Agent recognize that another specialist would help without allowing model text to create hidden work.  
**Trigger:** Runtime emits a structured delegation proposal.  
**Objects:** DelegationProposal; after policy/user authorization, Delegation and Run.  
**Logic:** validate proposer, route policy, budget, target, and references → auto-accept only when explicit Project policy allows; otherwise request user confirmation.  
**Canvas:** proposal badge/approval first; collaboration edge appears only after `DelegationCreated`.  
**Terminal handling:** rejected/expired proposals remain audit events but create no Run or active edge.

### C4 — Parallel independent work

**Intent:** work with several Agents concurrently.  
**Trigger:** multiple Sessions/Delegations have scheduled Runs.  
**Objects:** several Runs governed by Scheduler policy.  
**Logic:** at most one active Run per Session; start up to Project concurrency limit; remaining Runs stay visibly queued; terminal acknowledgement releases capacity.  
**Canvas:** each Agent and active edge reports its own state; queued work is distinguishable from working.  
**Terminal handling:** failure/cancellation of one Run does not silently cancel unrelated Runs.

### C5 — Result review, revision, and acceptance

**Intent:** determine whether delegated work satisfies its contract.  
**Trigger:** target Run produces a non-empty result.  
**Objects:** Delegation, result, evidence, revision Run attempts.  
**Logic:** `running → result_ready`; source/user compares evidence and acceptance criteria; revision schedules a new attempt linked to the same Delegation; acceptance is explicit.  
**Canvas:** target edge shows `Ready for review`; inspector exposes evidence, `Request revision`, and `Accept`.  
**Terminal handling:** accepted/failed/cancelled edge leaves Active view and remains in History with all attempts.

### C6 — Attach/import a resource

**Intent:** make an existing file, URL snapshot, dataset, or written note available as reusable context.  
**Trigger:** user chooses `Attach resource` or attaches a resource while composing a message/delegation.  
**Objects:** Artifact identity/version, locator/content, provenance, scope, hash.  
**Logic:** validate locator and access → snapshot/hash as required → set information scope → attach reference, not raw hidden content.  
**Canvas:** resource appears only in a selected context/lineage view, not automatically as a permanent top-level card.  
**Terminal handling:** archive hides it from default selection; physical source deletion is separate and impact-checked.

### C7 — Run produces or promotes an Artifact

**Intent:** preserve a useful report, diff, file, or structured result beyond a transcript.  
**Trigger:** Tool Gateway records a produced resource, or user promotes eligible Run output.  
**Objects:** versioned Artifact linked to producer Agent/Run and consumers.  
**Logic:** record provenance/hash/scope → proposed/imported → available → optionally verified; future changes produce new versions.  
**Canvas:** lineage can reveal `Run → produced Artifact → consumed by Delegation`; default active graph stays uncluttered.  
**Terminal handling:** supersede/archive, never silently overwrite lineage.

### C8 — Cancel, fail, disconnect, and recover

**Intent:** keep UI truth aligned with uncertain Runtime state.  
**Trigger:** user Stop, Runtime error, process loss, or extension restart.  
**Objects:** Run and, when applicable, Delegation.  
**Logic:** cancel is `requested → acknowledged → cancelled`; Stop remains visible during acknowledgement. Disconnect without a trustworthy terminal event becomes `interrupted`, not failed or completed. Restart resumes when the adapter proves capability; otherwise marks interrupted and offers retry as a new attempt.  
**Canvas:** Working → Stopping → Stopped, or Interrupted/Failed with actionable detail.  
**Terminal handling:** partial activity/evidence remains; retry never rewrites the prior attempt.

## 3. Secondary cases

### C9 — Configure collaboration policy

Create a labelled policy edge for allowed delegation direction, default review/escalation, permitted context classes, or budget. This edge changes Orchestrator validation and is therefore meaningful. It never grants Session transcript access by proximity or by itself.

### C10 — Inspect history and lineage

Switch from Active to History/Lineage filters to answer who requested, executed, reviewed, used, or produced something. These are projections over immutable events, not duplicate stored Canvas objects.

### C11 — Directly enter a delegated Agent's conversation

While Agent B executes a Delegation, the user may open B's Session and converse directly. New user messages default to B's private Session scope; they join the active Delegation only through an explicit `Share with this delegation` action. This prevents accidental context pollution.

## 4. Deferred case — independent Work Item

Only introduce a Work Item after evidence for backlog, scheduling, decomposition, dependency, or unassigned ownership. It is not required for C1–C11 and must not wrap every Run or Delegation.

## 5. Cross-case invariants

1. Agent prose is never evidence of a Run, Delegation, tool call, or collaboration edge.
2. No private Session information crosses to another Agent without explicit scope.
3. One active Run per Session; Project concurrency is enforced centrally.
4. Terminal history is archived/projected, not deleted.
5. Retry/revision creates a new Run attempt.
6. Every active edge opens an actionable domain object.
7. Spatial proximity changes no permission or execution behavior.
8. UI status comes from persisted events and Runtime acknowledgements.

