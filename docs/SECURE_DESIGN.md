# LENS Agentic Command Center - Security & Trust Architecture

## 1. Purpose
This document defines the security posture and decentralized trust model for the LENS Agentic Command Center and its Lixedin Exchange publication boundary.

LENS moves away from centralized "gateways" towards a decentralized, identity-aware architecture where every agentic step is cryptographically attributable and tamper-evident.

Key pillars:
- **Identity**: Veramo-backed DIDs (Decentralized Identifiers).
- **Governance**: LENS-owned 5-layer policy engine + GASTI DLT State Machine.
- **Trust**: GASTI (Governed Autonomous State Transition Infrastructure) on Hyperledger Fabric v2.5.
- **Privacy**: Vault-backed secret hygiene, public-safe projection, and hashed artifact references.
- **Controlled Autonomy**: Workflow cursor execution, capability discovery, MCP calls, local-service discovery, and self-evolution operate through registered capabilities rather than ad-hoc assistant behavior.
- **Portable Trust**: Lixedin Exchange stores signed public PIO / Persona Passport projections only; private tenant records, prompts, credentials, memory, and governance internals remain inside LENS.
- **Supervision Integrity**: Apache Kafka carries distributed supervision events after Postgres persistence, with in-process fallback for local/dev modes and doctor checks for broker/topic/lag health.

---

## 2. Security Objectives
The LENS security architecture provides:

1. **Strong Multi-Tenant Isolation**: Org-bounded data, roles, and provider configurations.
2. **Maker-Checker Enforcement**: Independent actor validation for all mutating task actions.
3. **Cryptographic Identity**: Unique Veramo DIDs for every agent and human role.
4. **Step-Level Authorization**: W3C Verifiable Credentials (VCs) or signed authorizations for every capability call.
5. **Governance Guardrails**: Loop circuit breakers and real-time Watchdog intervention.
6. **Institutional Quorum**: Multi-agent consensus requirement for high-risk ledger transitions.
7. **Immutable Auditability**: Non-repudiable receipts and settlements anchored to Hyperledger Fabric.
8. **Secret Hygiene**: Zero exposure of provider API keys; resolution only via LENS Vault.
9. **Forensic Integrity**: Cryptographically sealed Audit Certificates with integrity hashing.
10. **Cursor-Bounded Automation**: Automatic agent dispatch can only occur from saved workflow state, the current executable cursor position, and only when the task authority mode is `AUTONOMOUS`.
11. **Non-Destructive Suppression**: Stale tasks are hidden from normal displays without deletion, preserving audit recovery.
12. **ASI Skill Pool Enforcement**: Custom AI Personas have an admin-assigned skill allowlist enforced at the tool-call loop level. Out-of-pool skill use triggers a `SKILL_POOL_RESTRICTION` checkpoint, halting the loop pending admin action.
13. **Tool-Turn Budget Circuit Breaker**: A per-run `maxToolTurns` ceiling prevents runaway loops. Exhaustion saves a `BUDGET_EXCEEDED` checkpoint and halts execution without data loss.
14. **SSRF Prevention**: The `web_fetch` capability blocks all requests to localhost, loopback addresses, and RFC-1918 private ranges at the handler level.
15. **Provider-Neutral Secret Boundary**: Supported LLM providers (`anthropic`, `openai`, `openrouter`, `huggingface`, `groq`, `together`, `ollama`, `google-ai`, and custom OpenAI-compatible endpoints) resolve credentials server-side through tenant provider configs and vault references.
16. **Lixedin Publication Boundary**: Public Exchange packages are produced by `LixedinProjectionService`, signed by `LixedinPublisherService`, queued through `LixedinPublicationOutbox`, and accepted by the standalone Lixedin API only from trusted publisher identities.
17. **Supervision Event Boundary**: `SupervisionEventService` writes durable rows before handing events to `SupervisionBrokerService`; Kafka messages are keyed by `orgId`, carry `eventType` and `traceId` headers, and feed organization-scoped metrics plus `SUPERVISION_EVENT` socket fanout.

---

## 3. Core Design Principle: Decentralized Trust
LENS is the security and trust authority.

The architecture ensures that even if a provider, configured model endpoint, MCP tool, or specific agent session is compromised, the blast radius is contained by the LENS Governance layer and attributable via the Trust Substrate.

```text
Identity (DID) -> Org Boundary -> Policy Check -> Auth Receipt (VC)
-> Governed Execution -> DLT Anchoring (Fabric/Merkle) -> Audit Log
```

---

## 4. Security Layer Overview

```mermaid
graph TD
    U["Human Doer / Reviewer"] --> I["Identity Layer (Veramo DID)"]
    I --> G["Governance Layer (RBAC + Policy)"]
    G --> V["Auth Layer (Step Credential)"]
    V --> C["Cognition Layer (Tool Loop)"]
    C --> P["Provider Adapter (Vault-Backed)"]
    C --> X["Lixedin Projection Boundary"]
    C --> T["Trust Substrate (DLT Anchor)"]
    T --> UI["Command Center Trust Receipt"]
    X --> PUB["Signed Public PIO Package"]
```

---

## 5. Security Components

### 5.1 Identity Layer (Veramo)
Every agent possesses a unique, cryptographically attributable identity.
- **DIDs**: Uses `did:key` or `did:web` for zero-registry identity.
- **Scoping**: Identities are provisioned per-org and per-role (Doer, Reviewer).

### 5.2 Governance Layer
LENS filters every reasoning turn and tool request through its 5-layer stack.
- **Org/Task Check**: Ensures the session and task belong to the same tenant.
- **Role/Capability Check**: Prevents "Receiver" agents from performing "Doer" actions.
- **State Check**: Blocks status changes that violate the task lifecycle (e.g., jumping from Pending to Completed).

### 5.3 Authorization & Step Credentials
Mutating capabilities require a **Step Trust Envelope**.
- **VCs**: Verifiable Credentials signed by the LENS Governance DID.
- **Hashes**: Every step records a hash of the input, previous step, and policy decision.

### 5.4 Vault-Backed Provider Hygiene
- **Custody**: API keys are stored in the `TenantSecretVault`.
- **Resolution**: Keys are resolved server-side just before the provider call.
- **Masking**: UI and logs only see masked secret statuses (e.g., `Configured`).
- **Provider configs**: `AgentProviderConfig` records select provider key, model, settings, enablement, and secret reference without coupling the task runtime to one SDK.
- **SDK boundary**: Anthropic SDK imports stay under `server/src/agents/providers/anthropic/`; OpenAI SDK imports stay under `server/src/agents/providers/openai-compatible/`, with `workflow-design.controller.ts` acting as the documented multi-provider streaming facade.

### 5.5 GASTI DLT Trust Substrate
LENS utilizes GASTI (Governed Autonomous State Transition Infrastructure) on Hyperledger Fabric v2.5.
- **Anchored event families**: Four specific event families are recorded on the Fabric ledger; all other events are persisted in Postgres only:
  - **Task lifecycle** — `TASK_CLAIMED`, `TASK_SUBMITTED`, `TASK_APPROVED`, `TASK_REJECTED` via `AgenticLedgerService.recordStateTransition`.
  - **Session Sealed** — `SESSION_SEALED`: a Veramo Verifiable Credential (execution capsule VC) is issued and anchored at session terminal state, cryptographically proving who executed the session, what was submitted, and when it ended.
  - **SIPOC Step Boundary** — `STEP_SIPOC_LOGGED`: `StepSipocService` SHA-256 hashes a SIPOC (Supplier→Input→Process→Output→Customer) record at both design-time (workflow save) and execution-time (step completion), anchoring it to the ledger so every step boundary is immutably traceable by `stepExecutionId` or `sessionId`.
  - **Spawn Lineage** — `AGENT_SPAWNED`: child session creation records `parentSessionId`, `parentAgentDid`, `spawnDepth`, and initiating `stepExecutionId`.
- **Determinism**: The ledger uses transaction-native timestamps (`ctx.stub.getTxTimestamp()`) to ensure all endorsing peers reach the same state — no runtime clock calls.
- **Quorum**: High-risk transitions require signatures from both a DOER and a REVIEWER identity.
- **Spawn Lineage Anchoring**: Every sub-agent spawn anchors an `AGENT_SPAWNED` state transition via `AgenticLedgerService.recordStateTransition`, recording `parentSessionId`, `parentAgentDid`, `spawnDepth`, and the initiating `stepExecutionId`. The full spawn tree is non-repudiable.
- **Platform Watchdog**: The active governance watchdog is the **Focus service** (see §5.6) — a 30-second DB-polling service. It does not monitor the Fabric event stream. The old OpenClaw `RuntimeRiskLevel.PROHIBITED` mechanism is legacy and no longer active.

---

### 5.6 Focus — Active Platform Watchdog
The Focus service (`server/src/services/focus.service.ts`) acts as LENS's continuous platform conscience — running every 30 seconds across all tenant orgs.

From a security posture perspective, Focus provides:
- **Liveness enforcement**: Sessions silent > 10 min emit a `warn` `PLATFORM_ANOMALY`; sessions silent > 15 min emit a `critical` `PLATFORM_ANOMALY`. This two-tier alert lets operators detect stuck or compromised agent sessions before they can cause extended harm.
- **Stalled-task detection**: `IN_PROGRESS` tasks with no active session for > 5 min are flagged as anomalies, surfacing potential silent failures or abandoned delegations.
- **Queue saturation alerting**: BullMQ backlog > 10 waiting jobs triggers a warn anomaly, preventing covert resource exhaustion.
- **Cron overdue alerting**: Scheduled tasks missed by > 5 min are surfaced — ensuring governance-critical scheduled jobs (e.g., Merkle anchoring, audit log snapshots) cannot silently fail.
- **Operator visibility**: `PLATFORM_HEARTBEAT` emitted per org every 30 s provides a continuous, observable signal that the platform is healthy and all layers are within expected bounds.

---

### 5.7 Workflow Cursor Security
Workflow cursor automation is a controlled execution mechanism, not a free-form agent trigger.

Security rules:
- A task must be picked up and in an executable status before cursor automation can run.
- The workflow must be saved into the task sequence model before it can dispatch work.
- **Auto-dispatch is only permitted when `Task.agentAuthorityMode === 'AUTONOMOUS'`**. `DEFAULT` and `SUPERVISED` modes return without dispatching — the step stays READY and requires human action.
- Only `READY` steps delegated to `AI_AGENT` are auto-dispatched.
- Human steps remain `READY` and are not silently reassigned to an agent.
- Active, completed, failed, and skipped steps are locked from casual mutation to preserve the audit chain.
- The cursor refuses duplicate active delegations for the same step.
- Auto-dispatch failures are persisted in audit metadata; the workflow is not deleted or rewritten to hide the failure.

### 5.8 Capability Discovery, MCP, and Local Tool Controls
LENS supports discovery of registered capabilities, MCP servers/tools, Docker containers, listening ports, shared files, and workspace code. These surfaces are intentionally powerful and must remain governed.

Controls:
- `taskCapabilityRegistry` is the single source of truth for schemas and role/risk metadata.
- `discoverCapabilityHandlers()` loads declared handlers; controllers and prompts must not create private tool schemas.
- MCP server registration and tool invocation are explicit capabilities (`add_mcp_server`, `list_mcp_tools`, `call_mcp_tool`) and produce tool results.
- Local service discovery inspects containers and ports to propose candidates; it does not by itself grant authority to mutate those services.
- Workspace code tools are capability-gated and must respect tenant/toolset policy.
- Missing or disabled capabilities produce setup requests instead of hidden hardcoded workarounds.

### 5.9 Self-Evolution Controls
Self-evolution can improve LENS skills, but it is not permitted to create arbitrary operational power. Two distinct services manage this:

**`SelfEvolutionService`** (session-end review):
- Limited to skill capabilities: `skills_list`, `skill_view`, and `skill_manage`.
- Rate-limited to one run per org per 30 minutes; max 3 LLM turns (`MAX_ITER = 3`).
- May save reusable procedural knowledge only.
- Must not save secrets, credentials, one-off task facts, customer data dumps, or private transcript dumps.
- Skills must include required frontmatter so future discovery is explicit and reviewable.

**`SkillOptEngineService`** (ReflACT daily pipeline):
- Accumulates session trajectory records (`SKILLOPT_TRAJECTORY` events) from success/failure runs.
- Reflects, aggregates, and selects proposals at confidence ≥ 0.70.
- **All proposals are gated behind a `HUMAN_CHECKPOINT_REQUIRED` event** emitted into the active org session. No skill is mutated until an operator approves the checkpoint in the Command Center UI.
- Skill lifecycle management can mark agent-created skills stale/archive based on usage, preserving traceability.

### 5.10 Stale Suppression Controls
Admin stale suppression is a display and reporting control, not deletion.

Controls:
- Only admins can mark a task stale.
- The task row remains present with `staleAt`, `staleById`, and `staleReason`.
- Normal task boards, reports, workforce views, and watchdog task counts suppress stale records by default.
- Admin/audit paths can still include or recover stale records.

### 5.11 ASI Skill Pool Enforcement
Custom `AgentPersona` records (ASI) have an admin-assigned `allowedSkills` whitelist enforced inside `ToolCallLoopRunner`, not just in the capability handler.

Controls:
- When `ctx.allowedSkills` is non-null, the loop inspects every accumulated tool call before execution.
- Any call to `skill_view` or `skill_manage` targeting a skill name not in the allowlist triggers `SKILL_POOL_RESTRICTION`.
- The loop immediately checkpoints the session with `pendingToolCallId: '__SKILL_POOL_RESTRICTION__'` and emits a `BLOCKED` status with a human-readable reason directing the admin to add the skill in Admin → Personas.
- Execution halts; the session remains resumable once the admin updates the persona's skill pool.
- Built-in provisioned agent users (AGI) have `allowedSkills = null` — no pool restriction applies.

### 5.12 Tool-Turn Budget Circuit Breaker
A per-run `maxToolTurns` ceiling prevents runaway or adversarially driven loops.

Controls:
- Default `maxToolTurns` = 3 (set in `ToolCallLoopRunner`); configurable per tenant policy.
- When the ceiling is reached, the loop notifies the model ("You have used N tool turns"), saves a checkpoint with `pendingToolCallId: '__BUDGET_EXCEEDED__'`, and emits a `BUDGET_EXCEEDED` status.
- In `AUTONOMOUS` mode the checkpoint enables auto-continuation on the next wakeup. In `SUPERVISED` or `DEFAULT` modes a human must resume.
- No capability is executed after budget exhaustion — the loop exits cleanly without leaving partial state.

### 5.13 Web Access SSRF Controls
The `web_fetch` capability enforces server-side SSRF protection before any HTTP request is made.

Controls:
- A static deny-list blocks all requests to: `localhost`, `127.0.0.1`, `::1`, `0.0.0.0`, and RFC-1918 private ranges (`10.x`, `172.16.x`, `192.168.x`).
- A blocked request returns a `BLOCKED` capability result — no network call is made and the result is persisted to the tool event log.
- `web_search` uses external search provider APIs and is not subject to direct URL resolution, but requires the `internet_access` toolset to be enabled.
- Both capabilities are gated by the `internet_access` toolset; disabling the toolset removes them from the active capability set entirely.

### 5.14 Lixedin Exchange Publication Controls
Lixedin Exchange is a separate public service family. LENS remains the private tenant system of record.

Controls:
- LENS `/exchange` is the private control plane for PIO creation, profile editing, Persona Passport management, governance, publish/unpublish, and tenant context.
- `LixedinProjectionService` is the redaction boundary. It builds public-safe human and Persona payloads and excludes private HR data, system prompts, credentials, memory, buyer data, and tenant-only governance internals.
- `LixedinPublisherService` signs publication packages with the configured LENS publisher private key and sends only signed packages to the standalone Lixedin ingest API.
- `LixedinPublicationOutbox` provides durable publish/update/unpublish retry without requiring Lixedin to fetch from LENS.
- Lixedin API ingest verifies trusted publisher identity, signature, nonce/replay window, and package shape before storing public profiles.
- `trustedScopes` on `TrustedPublisher` allows publisher capability to be scoped by event type.
- Lixedin SSO uses `LIXEDIN_SSO_SECRET` to bridge authenticated LENS users into the public UI without sharing LENS credentials.
- Public owner routes (`/api/me`) are scoped to claimed public accounts and remain separate from LENS tenant governance controls.

### 5.15 Supervision Event Bus Controls
LENS uses Apache Kafka for distributed supervision events when configured, while keeping the database as the durable audit source.

Controls:
- `SupervisionEventService.publish()` first inserts `SupervisionEvent` rows with `orgId`, `eventType`, `workflowId`, `taskId`, `sessionId`, `leaseId`, `traceId`, payload, and timestamp.
- `SupervisionBrokerService` creates and uses the `lens.supervision.events` topic by default, with partition count and replication factor controlled by environment variables.
- Kafka producer messages are keyed by `orgId`, preserving tenant grouping for supervision metrics processing.
- Kafka consumer group `lens-supervision-metrics` applies events to `OrganizationMetricsService` and emits `SUPERVISION_EVENT` only to the matching organization socket room.
- When `KAFKA_BROKERS` is absent or Kafka initialization fails, the broker runs in-process so local/dev operation still applies metrics and socket fanout.
- `docker-compose.yml` runs `apache/kafka:3.7.0` as `lens_kafka`, disables auto-topic creation, stores data in `kafka_data`, and makes the API depend on Kafka health in the compose path.
- `server/src/cli/doctor/checks/kafka.ts` checks broker reachability, expected topic presence, consumer-group lag, and Kafka data directory size for operational supervision health.

---

## 6. Threat Model Summary

### Threat: Cross-tenant data leakage
- **Mitigation**: All database queries and agent capability requests are org-scoped in `AgentGovernanceService`.

### Threat: Provider API Key Exposure
- **Mitigation**: Keys are never sent to the client and never persisted in `AgentEvent` payloads. They reside exclusively in the `TenantSecretVault`.

### Threat: Agent "Hallucinating" Task Completion
- **Mitigation**: The `submit_task` capability is anchored to the GASTI ledger, requiring a deterministic state transition and providing a non-repudiable artifact hash for the settlement.

### Threat: Consensus Divergence (Non-determinism)
- **Mitigation**: The GASTI smart contract strictly uses `ctx.stub.getTxTimestamp()` instead of runtime clock calls, ensuring all endorsing peers reach the same state.

### Threat: Policy Violation Bypass
- **Mitigation**: Capability execution is blocked by `AgentGovernanceService`, task-status policy, authority-mode checks, human checkpoints, and capability setup gates before execution. Focus provides an additional DB-backed liveness/anomaly layer; it does not depend on Fabric event-stream intervention.

### Threat: Silent or Stuck Agent Session
- **Mitigation**: Focus service detects sessions with no heartbeat activity for > 10 min (warn) or > 15 min (critical). `AgentSession.lastHeartbeatAt` is updated on every tool completion (`publishToolCompleted`) and every explicit `heartbeat` capability call, ensuring the heartbeat is a continuous proof-of-liveness rather than a periodic ping.

### Threat: Spawn Tree Accountability Gap
- **Mitigation**: Every sub-agent spawn writes `parentSessionId`, `parentAgentDid`, `spawnDepth`, and `stepExecutionId` to `AgentSession` and anchors `AGENT_SPAWNED` on the GASTI ledger. The full spawn tree is auditable and non-repudiable from root session to leaf step sub-agent.

### Threat: Unwanted Agent Auto-Delegation
- **Mitigation**: Cursor automation is constrained to saved workflow state, executable task status, `READY` step status, `AI_AGENT` delegation, and no existing active delegation for the step. Human steps are never auto-converted to agent steps.

### Threat: Rogue Local Tool or MCP Invocation
- **Mitigation**: Local service discovery, MCP registration, MCP tool calls, and code workspace actions are declared LENS capabilities with toolset policy, role/risk metadata, and persisted tool results. Missing toolsets require setup requests rather than silent execution.

### Threat: Skill Poisoning Through Self-Evolution
- **Mitigation**: Self-evolution has a skill-only capability allowlist, must create reusable procedural skills, and is explicitly prohibited from saving secrets, customer data dumps, transcript dumps, or task-specific facts as skills.

### Threat: Accidental Evidence Loss Through Stale Cleanup
- **Mitigation**: Stale marking suppresses display only. It never deletes the task, run, step execution, event, evidence, or audit records.

### Threat: SSRF via Agent-Initiated Web Fetch
- **Mitigation**: `web_fetch` blocks all requests to localhost, loopback addresses, and RFC-1918 private ranges at the handler level before any network call is made. The block is logged as a `BLOCKED` tool result. The `internet_access` toolset must be explicitly enabled by an admin.

### Threat: ASI Persona Exceeding Assigned Skill Scope
- **Mitigation**: `ToolCallLoopRunner` checks every skill-related tool call against `ctx.allowedSkills` before execution. Out-of-pool skill access triggers a `SKILL_POOL_RESTRICTION` checkpoint and halts the loop. The persona cannot gain additional capabilities without an admin updating its allowlist.

### Threat: SkillOpt Poisoning via Trajectory Manipulation
- **Mitigation**: `SkillOptEngineService` proposals require a confidence score ≥ 0.70 and a `HUMAN_CHECKPOINT_REQUIRED` approval before any skill is mutated. An operator must explicitly approve in the Command Center UI. No automated skill writes occur via the ReflACT pipeline.

### Threat: Private Tenant Data Leaking to Lixedin
- **Mitigation**: Lixedin never pulls from LENS. LENS pushes only public-safe signed projections generated by `LixedinProjectionService`. Publication packages exclude prompts, credentials, private memory, salary/private HR data, buyer data, and internal governance details before signing.

### Threat: Forged or Replayed Public PIO Publication
- **Mitigation**: Lixedin ingest verifies trusted publisher records, public keys, signed package metadata, allowed algorithms, nonce/replay windows, and package IDs before accepting public profile writes.

### Threat: Cross-Tenant Supervision Event Leakage
- **Mitigation**: Supervision events carry `orgId` at the database, Kafka key, broker payload, metrics application, and socket fanout layers. The consumer applies metrics by `orgId` and emits only to `org:{orgId}` via `emitToOrganization`.

### Threat: Supervision Event Bus Outage
- **Mitigation**: Supervision event publication persists to Postgres before broker publish. If Kafka is unavailable at initialization, `SupervisionBrokerService` runs in-process and still applies metrics/socket fanout for the current API process. Doctor checks report broker reachability, topic presence, consumer lag, and Kafka storage footprint.

---

## 7. Success Criteria
The architecture is considered secure when:
- An auditor can verify the integrity of an agentic step using a DLT receipt.
- A tenant can revoke a provider key in the vault and immediately halt all related agent sessions.
- No raw secrets are found in any `AgentEvent` or `AuditLog` record.
- Cross-tenant capability calls are blocked and logged as governance violations.
- Auto-dispatched agent work can be traced to a saved workflow step, cursor decision, agent delegation, session events, SIPOC step records, and final task transition.
- Every workflow step boundary has an immutable SIPOC record on the Fabric ledger, traceable by `stepExecutionId` or `sessionId`.
- Every completed agent session has a `SESSION_SEALED` Veramo VC anchored on the Fabric ledger, proving who executed it and what was submitted.
- Stale tasks are recoverable for audit even when hidden from normal displays.
- Every deployed Lixedin PIO or Persona Passport can be traced to a LENS public-safe projection, signed package, outbox record, trusted publisher, and public profile version.
- Supervision events are traceable from `SupervisionEvent` persistence to Kafka topic/group processing or in-process fallback, organization metrics application, and org-scoped socket emission.

---
**Version**: 3.4.1
**Status**: Finalized - aligned to workflow cursor automation (AUTONOMOUS-mode gate), stale suppression, GASTI DLT anchoring (task lifecycle + SESSION_SEALED + SIPOC + AGENT_SPAWNED), ASI skill pool enforcement, tool-turn budget circuit breaker, SSRF prevention, SkillOpt human checkpoint gate, Focus watchdog, Apache Kafka supervision event bus, provider-neutral runtime boundaries, Lixedin signed projection controls, and capability discovery controls
**Last Updated**: 2026-06-18
