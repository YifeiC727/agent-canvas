# ADR-0005: Tool Gateway and Permission Broker

- Status: Accepted
- Date: 2026-11-30

## Decision

All Agent Canvas-owned tools and consequential external effects pass through a host-owned Tool Gateway and Permission Broker. Runtime-native sandbox activity is normalized and audited but never inferred solely from model text.

## Rationale

Tool descriptions, retrieved content, and model requests are untrusted. Approval, identity, schema validation, scope, secrets, and idempotency must remain outside the model loop.

## Consequences

- Every tool has effect and approval metadata.
- External writes show destination and payload before approval.
- Secrets are brokered by reference.
- Tool invocations have durable lifecycle and receipts.
- Agent Canvas exposes project capabilities through MCP proposal/read tools instead of granting direct database access.

