# Task, Artifact, and Collaboration Graph Model

Status: accepted product model for v1

Concrete workflows and terminal logic are enumerated in `use-case-catalog.md`.

## 1. Decision summary

Agent Canvas is an operational collaboration graph, not a free-form diagram editor.

- v1 does not expose a generic `Create Task` action.
- v1 does not expose a generic `Create Artifact` action.
- direct user-to-Agent work is represented by `Session → Run`.
- cross-Agent work is represented by `Delegation → Run attempt(s)`.
- a user may attach/import a real resource; a Run may produce an Artifact.
- Canvas edges are derived from executable policy or persisted collaboration facts. Spatial proximity has no domain meaning.

## 2. Why Task is deferred

The existing Delegation already owns the fields people expect from an assigned Task:

- requester and executor;
- goal and acceptance criteria;
- shared context;
- running/result-ready/revision/accepted lifecycle;
- Run attempts, result, and evidence.

Creating a Task for every Delegation would duplicate ownership and status. Direct conversation also does not need a Task wrapper; the submitted message schedules a Run in the selected Session.

### When a separate Work Item becomes justified

Introduce a `WorkItem` aggregate only after reference workflows prove the need to manage work before an executor or execution method is known, for example:

- backlog and prioritization;
- decomposition into several Delegations;
- dependencies between independently accepted outcomes;
- assignment/reassignment without rewriting history;
- scheduled or recurring work;
- user-owned tracking that may be completed without an Agent Run.

If introduced, the lifecycle is:

```text
draft → ready → assigned → in_progress → in_review → accepted
                    ↘ blocked         ↘ cancelled
```

Completion is retained as history, not deleted. `Archive` removes it from active projections. `Delete` is reserved for an unexecuted draft or explicit privacy erasure and creates an audited tombstone.

## 3. Artifact semantics

An Artifact is an addressable, versioned information object used or produced by work. A card without content or a reference is not an Artifact.

### Creation paths

1. **Attach/import** — the user selects an existing workspace file, URL snapshot, note with content, dataset, or external resource.
2. **Produce** — a Run creates a report, diff, structured result, generated file, or snapshot through the Tool Gateway.
3. **Promote** — the user accepts eligible Run output or evidence as a reusable Project Artifact.

The user action is labelled `Attach resource` or `Import`, not `Create Artifact`.

### Required identity

Every Artifact records:

- immutable Artifact ID and version;
- type and content/reference locator;
- producer/importer and originating Run when applicable;
- created time, hash, and provenance;
- information/sensitivity scope;
- verification state;
- consumers: Context Packages, Delegations, Decisions, and Runs;
- relationship to prior/superseding versions.

### Lifecycle

```text
proposed/imported → available → verified
                         ↘ superseded → archived
                         ↘ rejected
```

Artifacts are not marked “done.” Work consumes or produces them. A new version supersedes an old version without destroying lineage. Archiving removes an Artifact from default selection but preserves reproducibility. Removing a Canvas reference does not delete the underlying workspace file. Physical deletion requires an explicit, separately authorized action and must report downstream references.

## 4. Collaboration graph semantics

One visual line cannot safely mean every kind of relationship. The graph has three distinct layers.

### 4.1 Capability/policy topology

A durable, user-configured relationship may define:

- whether Agent A may propose delegation to Agent B;
- default review or escalation route;
- permitted Artifact classes or context scope;
- budget/concurrency policy for that route.

This edge can technically facilitate interaction because the Orchestrator uses it when validating and routing a Delegation. It never grants transcript access implicitly. If no policy topology is configured, Agents may still collaborate under Project policy and explicit user/delegation authorization.

### 4.2 Active collaboration

A directional edge appears when a persisted Delegation exists:

```text
Agent A ── delegates/reviews ──▶ Agent B
```

The edge is actionable: selecting it opens the Delegation inspector with goal, acceptance criteria, shared references, active Run, status, evidence, result, and review controls. Width/color/animation may communicate state, but text/icon must carry the same meaning.

After acceptance, failure, or cancellation, the edge leaves the default active view and remains available in history. It is not deleted from the Event Store.

### 4.3 Information lineage

Artifact and result relationships answer:

- what did this Run read;
- what did it produce;
- what was passed to another Agent;
- which Decision or result depends on it.

Lineage is shown on demand in an inspector or filtered graph. Showing every historical information edge on the default Canvas would create an unreadable hairball.

## 5. Spatial layout

Proximity is presentation only unless the user explicitly applies a named grouping or policy. Dragging Agent A next to Agent B does not share context, authorize tools, or create collaboration.

Useful layout behaviors include:

- cluster Agents with active shared work;
- place requester and executor near the selected Delegation;
- highlight upstream/downstream lineage on selection;
- retain user positioning as a view preference;
- provide filters for active work, policy topology, and history.

The UI must never imply that distance itself changes execution.

## 6. Interaction rules

- Dropping an Agent onto another Agent may open a `Propose delegation` form; it cannot silently start work.
- Connecting two Agents may configure a labelled policy route; an unlabeled decorative edge is rejected.
- Dropping an Artifact onto an Agent attaches its reference to a draft message/delegation after scope confirmation.
- Selecting an active edge opens its real domain object rather than a style editor.
- Removing a policy edge changes future routing only; it does not erase past Delegations.
- Cancelling a Delegation stops active attempts according to Runtime semantics but retains results/evidence already produced.

## 7. Product tests

1. Dragging Agents adjacent changes no permissions, context, or orchestration state.
2. Agent text claiming collaboration creates no edge.
3. `DelegationCreated` creates one directional active edge with inspectable shared references.
4. Accepted/cancelled/failed Delegations leave the active projection and remain in history.
5. A configured policy edge affects Orchestrator validation but never grants private Session access.
6. Imported and produced Artifacts expose provenance and consumers.
7. Archive preserves Artifact versions and Run reproducibility.
8. Removing an Artifact from Canvas does not delete its source file.

