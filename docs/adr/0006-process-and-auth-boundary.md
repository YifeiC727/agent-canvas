# ADR-0006: Process and Authentication Boundary

- Status: Accepted
- Date: 2026-11-30

## Decision

For V1, the framework-independent Core runs in the VS Code Extension Host process through explicit ports. Codex app-server runs as a supervised child process over stdio. The Project MCP server also uses local stdio transport and does not expose a TCP listener.

Runtime authentication uses supported Runtime flows only:

- local Codex app-server may use the authenticated state supported by the installed/configured Codex CLI;
- a distributed Sign in with ChatGPT flow must manage its own OAuth token lifecycle;
- API-based adapters read API credentials from VS Code SecretStorage;
- Agent Canvas never scrapes credentials or token files from another VS Code extension.

## Rationale

An independent daemon would add installation, discovery, authentication, port security, upgrade, and crash-recovery work before the Core contract is stable. Stdio keeps local trust boundaries narrow while preserving a future transport migration.

## Consequences

- Domain Core packages cannot import `vscode`; the Extension Host supplies filesystem, secret, clock, event-store, and process ports.
- Closing/restarting the Extension Host requires supervised Runtime shutdown and event-based recovery.
- No unauthenticated localhost HTTP endpoint exists in V1.
- A later daemon must implement the same Application API and Domain Protocol.
- Runtime availability is verified by a real initialization/turn, not inferred from a model catalog or installed file alone.

