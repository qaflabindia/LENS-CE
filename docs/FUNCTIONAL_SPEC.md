# LENS Productivity Platform - Functional Specification

## 1. Introduction
LENS (Logging Efficiency and Satisfaction) is a premium, enterprise-grade multi-tenant productivity platform designed to provide a "Single Pane of Productivity Truth" for distributed teams. It combines task orchestration, resource allocation, and automated scheduling with a high-end glassmorphic UI.

LENS is the **Agentic Command Center** for mixed human-agent work. It provides the enterprise control surface for agent session management, live execution visibility, human checkpoint approvals, event timeline replay, provider configuration, and Lixedin Exchange publication.

LENS integrates a provider-neutral agent architecture:
- **LLM Provider Matrix**: Native Anthropic support plus OpenAI-compatible providers for OpenAI, OpenRouter, Hugging Face, Groq, Together, Ollama, Google AI, and custom base URLs.
- **Memory and Knowledge Graph Layer**: Tenant-selectable memory providers including native LENS Postgres memory, LlamaIndex/pgvector, external memory providers, and optional Kuzu property graph memory.
- **Context Engineering**: Memory prefetch, session-end memory extraction, optional LLM/LlamaIndex context compression, and workflow-assistant history/task-context injection.
- **Workflow Cursor Automation**: Saved task sequences drive executable task runs. In `AUTONOMOUS` mode the cursor dispatches ready `AI_AGENT` steps; in `DEFAULT` and `SUPERVISED` modes ready agent steps wait for human action.
- **Persona-Centered Execution**: Agent Personas represent stable work identities, while users and agent users remain credential, DID, signature, and ledger identities.
- **Durable Wakeup Runtime**: Assignment, schedule, manual action, approval resolution, and comment mention events can request persona execution through persisted wakeups and heartbeat runs.
- **Persistent Capability Discovery**: The agent command center discovers capabilities, MCP tools, local services, shared files, sessions, and skills during execution instead of relying on hardcoded task scripts.
- **Distributed Supervision Events**: Supervision events are persisted, then applied through Apache Kafka when configured or an in-process broker fallback when Kafka is unavailable.
- **Veramo** for agent DID identity and W3C Verifiable Credential capability scoping.
- **GASTI (Governed Autonomous State Transition Infrastructure)**: Hyperledger Fabric v2.5 substrate for institutional governance and non-repudiable state transitions.
- **Agentic Execution Stack**: Capabilities, Cognition, Control, Collaboration, Coordination, Governance, Memory, and Context layers.
- **Lixedin Exchange**: Standalone public professional network for portable PIOs and Persona Passports deployed from signed, public-safe LENS projections.

---

## 2. User Personas & Access Control (RBAC)
The platform supports four distinct personas, each with specific permissions and dashboards:

| Persona | Description | Key Capabilities |
|:---|:---|:---|
| **Doer** | Task executant | View "My Day" calendar, execute tasks, log time/quantities, submit for review. |
| **Reviewer** | Quality controller | Manage team queues, approve/reject task completions, allocate resources. |
| **Client** | Progress tracker | Request ad-hoc tasks, track project deliverables, monitor SLA compliance. |
| **Admin** | System orchestrator | Manage organizations, configure projects/Clusters, configure LLM providers, memory providers, context compression, and agent-loop policy. |
| **Sovereign Admin** | Trust and Governance operator | Manage tenant policies, DIDs, VCs, GASTI reconstruction, audit anchors, and institutional forensics. |

---

### 2.1 Agent Personas and Credential Identity
LENS separates work identity from credential identity.

| Identity surface | Meaning |
|:---|:---|
| **Persona** | Durable role/runtime/work identity used for planning, assignment, Cluster membership, policy, budget, and runtime configuration. |
| **User / agent user** | Credential, DID, signature, authentication, and ledger identity. |
| **Session** | One execution attempt or interaction with event continuity. |
| **Delegation** | Authorized assignment contract that targets a role or known Persona. |
| **Wakeup** | Durable request asking a Persona to run. |

An `AgentPersona` belongs to an organization and may have `orgId`, `name`, `role`, `title`, `status`, `reportsToPersonaId`, `capabilities`, `providerConfig`, `runtimeConfig`, `heartbeatPolicy`, `budgetLimit`, `spendToDate`, `pauseReason`, and `pausedAt`. A Persona may join one or more Clusters, may report to another Persona, and may run many sessions.

`agentUserId` stays attached to authentication, DID signing, and ledger receipts. `personaId` identifies the work identity a session acted as. This prevents LENS from pretending that a provider, model, token, or user credential is the business identity of the worker.

---

## 3. Core Functional Modules

### 3.1 Multi-Tenant Architecture
- **Data Isolation**: Strict separation of data between organizations.
- **Hierarchy**: Organization → Project → Cluster → User/Persona. Human members attach to Clusters via `TeamMember`; AI Personas attach via `ClusterPersonaMember`.
- **Domain Mapping**: Support for organization-specific domains and settings.

### 3.2 Task Management (Maker-Checker Flow)
The platform implements a rigorous "Maker-Checker" workflow to ensure output quality:

1.  **Pending**: Task created (automated or manual) and awaiting assignment/start.
2.  **In Progress**: Task currently being executed by a Doer.
3.  **Pending Review**: Task completed by Doer, awaiting Reviewer validation.
4.  **Completed**: Task verified and closed.
5.  **Cancelled**: Task decommissioned.

The maker-checker model applies equally to human and agent work:
- human maker → human checker
- agent maker → human checker
- human maker → agent checker
- agent maker → agent checker
- **Institutional Quorum**: High-risk paths require ledger-verified consensus between multiple agent/human identities.
- all sensitive paths preserve human override
- human/agent co-working remains primary; agent-agent orchestration is a secondary execution pattern

### 3.2.1 Functional Flow (Task Lifecycle)
```mermaid
stateDiagram-v2
    [*] --> Pending: Client/System Creates
    Pending --> InProgress: Doer Starts
    InProgress --> PendingReview: Doer Completes (Log Actuals)
    PendingReview --> Completed: Reviewer Approves
    PendingReview --> InProgress: Reviewer Rejects (Rework/Self-Correction)
    PendingReview --> Cancelled: Admin/Client Cancels
    Pending --> Cancelled: Admin/Client Cancels
    Completed --> [*]
    Cancelled --> [*]
```

### 3.2.1.1 Workflow Cursor Functional Flow
The current task execution model is cursor-driven:

1. A user picks up a task. This marks the task as started and moves it to `IN_PROGRESS`.
2. A human or the Workflow Assistant creates or updates workflow steps.
3. Saving the workflow creates or updates the executable `TaskRun` and reconciles step readiness.
4. LENS advances the workflow cursor to the next `READY` step.
5. If the next step is delegated to `AI_AGENT` **and the task authority mode is `AUTONOMOUS`**, LENS automatically creates the agent delegation and starts the session. In `DEFAULT` or `SUPERVISED` modes the step is left `READY` and the human must trigger it.
6. If the next step is delegated to a human lane, the step remains `READY` and can still be edited before execution in all modes.
7. Active, completed, failed, and skipped steps are locked to preserve audit integrity; future ready or blocked steps remain configurable.
8. When a step completes, LENS advances the cursor again.
9. When all steps reach terminal status, the executable `TaskRun` completes. The task itself remains in `IN_PROGRESS` (or `PENDING_REVIEW` if a review step was active) and notifies the assigned Doer to submit final deliverables and quality actuals (`actualQty`, `actualTime`, execution narration, error classification). The task moves to `COMPLETED` only once final deliverables and review approvals are recorded.

The user does not need to manually delegate every agent step. Delegation is an execution consequence of the saved workflow and the cursor position.

### 3.2.1.2 Stale Suppression
Admins can mark a task as stale. Stale tasks are hidden from normal task boards, metrics, reports, workforce views, and watchdog task counts by default. The task is not deleted; the system records `staleAt`, `staleById`, and `staleReason` so auditors can recover the suppressed record.

### 3.2.1.3 Durable Wakeup and Heartbeat Flow
Agent work enters the runtime through a durable wakeup request instead of an implicit in-memory dispatch.

Wakeup sources:
- `ASSIGNMENT`: a task, run, or step is assigned to a Persona.
- `SCHEDULE`: a recurring schedule reaches its due time.
- `MANUAL`: a human explicitly asks a Persona to run.
- `APPROVAL_RESOLUTION`: a blocked checkpoint is approved, rejected, or sent for rework.
- `COMMENT_MENTION`: a human or Persona mentions a Persona in task context.

Runtime flow:

```text
wakeup request
  -> queued heartbeat run
  -> claim
  -> execution lock
  -> provider-neutral run
  -> capability events, logs, metrics, trust receipts
  -> finalize
  -> release lock
  -> retry or handoff if required
```

The heartbeat run is the durable runtime ledger. The agent session remains the conversation, tool, and continuity record. Usage and cost are recorded through agent run metrics and linked back to the Persona and session for future budget checks.

The heartbeat run records the runtime truth: `orgId`, `personaId`, `agentUserId`, `taskId`, `delegationId`, `sessionId`, `wakeupRequestId`, `source`, `status`, `contextSnapshot`, `startedAt`, `finishedAt`, `error`, `usage`, `cost`, `sessionBefore`, `sessionAfter`, and `logRef`.

### 3.2.2 Execution Authorization
Every agentic action must pass through **Agent Governance**. The policy determines:
- whether the actor may execute as maker or checker
- whether a distinct checker is required
- whether human judgment is mandatory
- which LENS capabilities are allowed
- whether the step requires a human checkpoint
- which provider/model is allowed for the tenant and role
- the maximum tool turns, runtime ceiling, repeated-failure threshold, and trust receipt requirement

LENS issues a **Verifiable Credential (VC)** or derived step-credential encoding these permissions. No agent executes a mutating capability without a valid authorization hash and a corresponding DLT receipt.

**Authority modes** (stored on `Task.agentAuthorityMode`):

| Mode (stored value) | UI label | Cursor behaviour | Checkpoint rule |
|---|---|---|---|
| `DEFAULT` | Manual | No auto-dispatch; human triggers each step | Agent is read-only assistant; Doer performs task mutations |
| `SUPERVISED` | Supervised | Agent chat active; cursor does not auto-dispatch | Mutating capabilities and `requiresHumanCheckpoint` capabilities require human checkpoint approval |
| `AUTONOMOUS` | Autonomous | Cursor auto-dispatches ready `AI_AGENT` steps without human action (restricted to `SLA` tasks with scheduled due-date windows) | Capability's own `requiresHumanCheckpoint` flag |

Functional capability catalog:
- `claim_task`: claim assigned work before execution.
- `submit_task`: submit completed Doer work with actuals, narration, and optional structured output.
- `approve_task` / `reject_task` / `request_rework`: Reviewer actions, requiring human checkpoint approval in governed paths.
- `heartbeat`: record liveness/progress without changing task state.
- `log_event`: append normalized auditable notes such as `NOTE`, `PROGRESS`, or `BLOCKED`.
- `hold_task`: place work on hold when external clarification is required.
- `submit_visual_evidence`: attach visual evidence with description and optional hash.
- `delegate_steps`: propose and persist step-level workflow delegation.
- `query_tasks`: query task state for planning and situational awareness.
- `skills_list`, `skill_view`, `skill_manage`, `skill_curator`: inspect, update, and lifecycle-manage reusable LENS skills.
- `list_shared_files`, `read_shared_file`, `validate_file`, `generate_report`: inspect shared workspace files and produce governed reports.
- `mcp_fetch`, `add_mcp_server`, `list_mcp_tools`, `call_mcp_tool`: discover and invoke MCP servers/tools.
- `register_connector`, `use_connector`: register and invoke connector capabilities.
- `code_read_file`, `code_write_file`, `code_list_directory`, `code_search`, `code_run_script`, `python_environment`, `discover_local_services`: inspect the workspace, run Python in a governed environment, discover local services and containers, and run governed local scripts when the `code_executor` toolset is enabled.
- `web_fetch`, `web_search`: dynamically discovered extension capabilities for URL fetch and web search when the `internet_access` toolset is enabled.
- `discover_capabilities`, `request_capability_setup`, `session_search`: discover available capabilities, request missing setup, and search prior agent sessions.

### 3.2.3 Agent Lanes: Receiver, Doer, and Reviewer
LENS separates intake/planning from execution/review.

- **Human Receiver / Client** is the human request originator.
- **Receiver Agent** is an intake and planning capability only.
- **Doer Agent** is the primary execution lane for completing tasks.
- **Reviewer Agent** is the primary checking lane for validating work.

The Receiver agent assists with:
- interpreting incoming requests
- proposing decomposition and workflow drafts
- proposing task sequences and dependencies

### 3.2.4 Sub-Agent Spawn Tree

A Doer agent may spawn parallel step sub-agents via `spawnStepAgents`. Each step sub-agent:
- Receives its own `AgentSession` with a unique `sessionKey` (`:step-XXXXXXXX` suffix)
- Carries full spawn tree lineage: `parentSessionId`, `parentAgentDid`, `spawnDepth`, `stepExecutionId`
- Has its own governance and heartbeat lifecycle

When all sibling step sub-agents reach terminal status (`COMPLETED`, `SKIPPED`, `FAILED`, `CANCELLED`, or `BLOCKED`), LENS automatically:
1. Marks the parent `TaskRun` as `COMPLETED`
2. Signals the parent agent session via the `steps:aggregated` event so it can resume
3. Emits `TASK_RUN_COMPLETED` to the org's WebSocket room

The entire spawn tree is non-repudiable: every sub-agent spawn anchors an `AGENT_SPAWNED` ledger entry via GASTI.

### 3.3 The Fair Scheduler
A proprietary scheduling engine that automates task generation using a custom notation system:
- **Notation System**: Weekly (`w1-w7`, Sun-Sat), Monthly (`m+N` / `m-N`), Quarterly (`q+N` / `q-N`), Half-Year (`h`), Annual Calendar (`y`), Annual Fiscal Year (`a+N` / `a-N` mapped to tenant `fiscalYearStart`/`fiscalYearEnd`), and Daily (`d`).
- **Working Day Logic**: Automatic skipping of weekends (Saturday & Sunday) and assignee-mapped multi-set holiday calendars (or tenant default holiday calendar when no individual calendar is assigned). Workday calculations dynamically bypass regional and religious holidays defined in the Hub's Holiday Calendars.
- **Generation & Dispatch Model**: Eager bulk propagation generates discrete `Task` records (`status: PENDING`, tagged with `scheduleId` and `originTaskId`) across the requested recurrence window; minutely background cron (`autoStartScheduledAgenticRuns`) evaluates due-date execution windows for autonomous agentic dispatch.
- **LENS as Scheduler of Record**: All recurring SLA missions are persisted and ordered through the fair scheduler before being delegated to human or agent lanes.

### 3.4 Cluster Management (Resource Clusters)
- **Virtual Clusters**: Cross-functional groups spanning multiple projects.
- **Resource Allocation**: Define percentage allocation for members across clusters.
- **Reviewer Mapping**: Assign specific reviewers to clusters.
- **Human Membership**: Human membership remains represented by `TeamMember`.
- **Persona Membership**: Agent Persona membership is represented separately by `ClusterPersonaMember` with `teamId`, `personaId`, `allocationPct`, `isReviewer`, and `joinedAt`.
- **Identity Separation**: Personas can participate in Cluster capacity and review mapping without being modeled as human users.

### 3.5 Agentic Command Center
LENS provides a premium operator experience for agent operations:
- **Command Overview**: Live view of queued, running, blocked, and completed agent sessions.
- **Task Workbench**: Focused chat UI for Doer briefings and workflow drafting.
- **Run Timeline**: Detailed event stream showing tool calls, governance decisions, and trust receipts.
- **Capability Hub**: Visibility into available LENS capabilities, risk levels, and categories.
- **Trust Drawer**: Verification of Veramo DIDs, step credentials, and DLT anchor receipts (Fabric/Merkle).
- **Governance Summary**: Hub view for policy decisions, blocked actions, and human checkpoint requests.
- **Forensic Audit Center**: Export system for cryptographically sealed JSON Audit Certificates.
- **Institutional Settlement**: Anchoring interface for non-repudiable bank advice and payroll artifacts.
- **Provider Admin**: Secure configuration of Anthropic and OpenAI-compatible providers via the LENS Vault.
- **Memory Admin**: Tenant-level selection and configuration of native, external, vector, or graph memory providers.
- **Context Compression Admin**: Tenant-level selection of `none`, `llm`, or `llamaindex` context compression with vaulted auxiliary credentials.
- **Capability Discovery**: Runtime discovery of registered handlers, enabled toolsets, available MCP servers, local Docker/port candidates, shared workspace files, prior sessions, and skills.
- **Self-Evolution Review**: Session-end review can create or patch durable, reusable skills under skill-only controls (rate-limited to once per org per 30 minutes, max 3 LLM turns); it must not save one-off task facts, secrets, or private transcript dumps.
- **SkillOpt / ReflACT Pipeline**: Daily batch pipeline (`SkillOptEngineService`) accumulates session trajectories (`SKILLOPT_TRAJECTORY` events), reflects on success/failure patterns, aggregates proposals, and gates final skill mutations behind a human checkpoint in the Command Center UI. Confidence threshold for proposals: ≥ 0.70.
- **SIPOC Anchoring**: Every workflow step boundary writes a SIPOC (Supplier→Input→Process→Output→Customer) record at design-time and execution-time, anchored to the GASTI ledger so the full process chain is immutably auditable.
- **Workflow Automation Surface**: The task modal and assistant save workflow steps into the same sequence model. Saving an executable workflow advances the cursor and starts the correct human or agent lane automatically.
- **Platform Watchdog (Focus)**: Real-time cross-layer platform health view — session liveness, stalled tasks, queue depths, cron status, and next-action predictions updated every 30 seconds. Thresholds: session soft-warn at 10 min silent, session critical at 15 min, stalled task at **5 min** (IN_PROGRESS with no live session). Critical anomalies surface as `PLATFORM_ANOMALY` alerts.
- **Supervision Event Bus**: Session, workflow, task, queue, lease, recovery, and heartbeat signals are persisted as `SupervisionEvent` rows and distributed through the `lens.supervision.events` Kafka topic when configured. Organization metrics and `SUPERVISION_EVENT` socket updates are applied by the broker.
- **Spawn Tree Viewer**: Visualisation of parent → child session lineage for multi-step parallel agent runs, backed by `parentSessionId` and `spawnDepth` fields on `AgentSession`.

---

### 3.6 Provider, Memory, and Context Administration
Admins can configure the intelligence substrate without changing application code.

**Provider configuration**
- Supported provider keys: `anthropic`, `openai`, `openrouter`, `huggingface`, `groq`, `together`, `ollama`, `google-ai`, and custom OpenAI-compatible endpoints with `settings.baseUrl`.
- Each provider config includes provider key, model, enabled status, settings, and vaulted secret reference.
- Tenant policy controls allowed models, model tier, max tool turns, max runtime, repeated-failure threshold, human checkpoint defaults, trust receipt requirement, and anchoring failure mode.
- Persona policy selects provider/runtime defaults without making the provider the Persona's identity.
- The workflow assistant can list enabled providers and stream responses from Anthropic native or OpenAI-compatible models.

**Memory provider configuration**
- Supported memory provider keys: `lens`, `honcho`, `hindsight`, `mem0`, `graphiti`, `langraph`, `llamaindex`, and `kuzu`.
- `lens` stores reusable org memory in Postgres.
- `llamaindex` supports vector-backed memory workflows using pgvector.
- `kuzu` stores organization-isolated graph memory in an embedded property graph.
- Secret memory config fields (`apiKey`, `openaiApiKey`, `auxApiKey`) are vaulted and masked in admin responses.

**Kuzu knowledge graph behavior**
- Each organization has a separate Kuzu database directory under `server/data/kuzu/<orgId>/`.
- The graph models memories, sessions, entities, communities, similarity edges, temporal chains, and memory-to-session links.
- Retrieval combines vector similarity, text/entity lookup, graph expansion, and community summaries when configured credentials allow embeddings and entity extraction.
- Kuzu Explorer is available for development inspection through `scripts/kuzu-explore.sh` and `docker-compose.kuzu.yml`.
- Functional proof caveat: no graph appears in Explorer until a tenant has selected Kuzu and at least one agent session has written memory.

**Context engineering behavior**
- Before an agent run, LENS can prefetch organization memory and inject it into the prompt as org memory context.
- At session end, LENS can extract procedural, semantic, and episodic learnings from high-signal session events.
- Context compression can be disabled or backed by an auxiliary LLM or LlamaIndex compressor.
- Compression threshold and auxiliary credentials are tenant-admin settings, with secrets stored in the vault.

### 3.7 Agentic Layer Responsibilities
The user-facing command center maps to a concrete functional stack:

| Layer | User-facing function |
|:---|:---|
| Capabilities | Defines what agents can do in LENS: task actions, workflow delegation, file/report work, MCP calls, connector use, code/workspace inspection, local service discovery, session search, and skill curation. |
| Cognition | Runs the model/tool loop, feeds tool results back to the model, applies guardrails, and manages compressed context. |
| Control | Starts, cancels, retries, resumes, and marks sessions through QUEUED, RUNNING, WAITING_FOR_TOOL, BLOCKED, COMPLETED, FAILED, STALE, or CANCELLED. |
| Collaboration | Applies tool calls to LENS task services and publishes timeline events, logs, and trust receipts to the Command Center. |
| Coordination | Dispatches wakeups, claims heartbeat runs, advances the workflow cursor, fans out step sessions, aggregates step completion, manages queues, and runs schedules. |
| Governance | Enforces tenant, task, role, state, provider, Persona budget, checkpoint, and trust policies before capability execution. |
| Memory | Retrieves and stores reusable org learnings across sessions. |
| Context | Shapes prompt context, memory context, history windows, and optional compression. |

### 3.8 Functional API Surfaces
The product exposes the following user-visible functions through authenticated UI/API paths:

- **Agent task callbacks**: claim, submit, approve, reject, log task event, and log blocked violation (`/violations`; there is no separate `/governance-events` callback route).
- **Agent session controls**: list sessions, view session detail, replay events, cancel active sessions, approve human checkpoints, and retry failed/cancelled sessions.
- **Agent Persona management**: create, update, delete, pause, resume Personas; manage Cluster membership; check budget.
- **Wakeup management**: list wakeup requests by task or Persona; cancel pending wakeups.
- **Admin controls**: manage provider configs, agent-loop settings, memory settings, context-compression settings, forensic certificates, stale suppression, GASTI reconstruction, rolling usage analytics, and per-session cost receipts.
- **Skills Hub**: browse, create, update, and delete system and agent-created skills via `/api/skills`.
- **Toolsets**: list available toolsets; enable/disable per org via `/api/toolsets` (admin only).
- **Tools Hub**: manage MCP server registry, tenant vault keys, and provider config list via `/api/tools-hub` (admin only).
- **Workspace**: list workspace roots, list directories, download, upload, delete, and rename workspace files via `/api/workspace`.
- **Workforce**: worker liveness, portfolio headcount, 30-day performance metrics, per-user My Day, exceptions, notification signal matrix, and worksite-type update via `/api/workforce`.
- **Gateway / Webhooks**: inbound event bindings for Slack, Telegram, WhatsApp, Teams, and Google Chat via `/api/gateway`.
- **Supervision Metrics**: distributed supervision events update organization metrics and live operator counters through Kafka-backed or in-process broker application.
- **LENS Exchange control plane**: private PIO, Persona Passport, publication, Lixedin SSO, directory, vault, talent graph, alumni, and internal connection flows via `/api/lix` and `/api/intelligence-exchange`.
- **Standalone Lixedin Exchange**: public search/profile/trust routes, signed ingest, native auth, owner `/me` routes, relationships, content, messages, and admin moderation in the `lixedin/server` service.
- **Workflow design assistant**: save/load task-scoped conversation history, list enabled providers, and stream model responses with task context.
- **Task workflow controls**: get/save task sequences, list agent options, delegate agent work, inspect delegation state, control delegation, and complete individual workflow steps.

### 3.9 Workforce Module
LENS tracks the human and agent workforce as first-class operational data.

| View | Data |
|:---|:---|
| **Liveness** | Per-worker ACTIVE (seen ≤4h), IDLE (≤24h), OFFLINE; open task count; worksite type |
| **Portfolio** | Org-wide ONSITE/REMOTE/HYBRID headcount breakdown |
| **Performance** | 30-day completion count, error count, feedback score, efficiency (completed ÷ (completed + errors)) per worker |
| **My Day** | Today's scheduled and IN_PROGRESS tasks for the authenticated user |
| **Exceptions** | Tasks flagged with an error type for supervisory review |
| **Notification signals** | 30-day notification signal matrix with read-rate per notification type |

Workers have a `worksiteType` (`ONSITE`, `REMOTE`, `HYBRID`) and `lastSeenAt` field. Admins can update worksite type for any user. The `WorkforcePage` in the UI provides a 5-tab view across all of the above.

### 3.10 Gateway and Webhook Channels
LENS accepts inbound events from five messaging platforms via the `/api/gateway` surface:

| Channel | Adapter |
|:---|:---|
| Slack | Slack event/slash-command webhook |
| Telegram | Telegram Bot API webhook |
| WhatsApp | WhatsApp Business API webhook |
| Microsoft Teams | Teams outgoing webhook |
| Google Chat | Google Chat card/event webhook |

Each adapter self-checks `isConfigured()` at registration. Binding between channel and org/task is configured via the admin binding endpoint.

### 3.11 Lixedin Exchange
Lixedin Exchange gives LENS workers and Personas a portable public identity surface without turning the public network into a tenant admin console.

Functional boundary:
- **LENS `/exchange`** is the private tenant control plane for creating, editing, deploying, and undeploying human PIOs and Persona Passports.
- **LENS publisher** builds public-safe projections, signs publication packages, and drains durable outbox entries.
- **Standalone Lixedin API** stores public profiles, relationships, content, messages, trust badges, verification anchors, and owner account data.
- **Standalone Lixedin UI** provides public directory/search, public profile pages, network context, follow/connect actions, SSO, sign-in/sign-up, and owner `/me` profile editing.
- **Lixedin MCP server** exposes publishing, search, profile, trust badge, content, follow, connect, and analytics tools over stdio.

Human PIO functions:
- edit identity header, headline, summary, location, employment, education, skills, certifications, projects, languages, and online profiles
- deploy/undeploy public profile to Lixedin
- view canonical public profile URL after deployment
- manage LENS-side directory, vault credentials, alumni state, connections, talent graph, and organization profile context

Persona Passport functions:
- publish public Persona identity, role, autonomy boundary, capability summary, governance summary, trust metrics, audit history, and safety guarantees
- keep prompts, credentials, memory, private buyer data, and internal governance records out of public payloads
- show deployed/private status and public Lixedin URL when available

Public Exchange functions:
- search public humans, Personas, companies, projects, newsletters, jobs, and events
- view `PioPublicDocument` profile pages with header, sections, owned resources, attestations, trust anchors, network context, and version metadata
- authenticate natively or through LENS SSO
- follow, connect, subscribe, block/unblock, and inspect relationship state
- manage owner profile fields and owned resources through `/api/me`
- use content and message APIs; full public UI depth for feed and inbox remains the current roadmap focus

## 4. User Experience & Design Spec
- **Glassmorphic UI**: Backdrop blur, vibrant accents ("LENS Beam" Cyan), and midnight backgrounds.
- **Actual Design Framework**: Custom Tailwind CSS utilities and tokens, not Shadcn/Radix. Core classes include `glass-card`, `glass-input`, `btn-luxury`, `text-luxury-gradient`, `skeleton-shine`, and `scroll-container-luxury`.
- **Visual Tokens**: Prefer shared classes such as `glass-card`, `text-primary`, `bg-primary/10`, and `border-primary/30`; dark background is `#030612`, and code/editor panels use `#0a1020`.
- **Typography and Components**: Plus Jakarta Sans for body text, Outfit for headings, Lucide icons, Framer Motion transitions, TanStack Query server state, Zustand app state, ECharts/Recharts data visuals, and Socket.io live telemetry.
- **Charting Model**: Dashboard and Insights use ECharts through `echarts-for-react` for canvas-rendered line, pie, and bar charts, with Recharts fallbacks through `ChartFallback`. `useChartTheme` resolves CSS variables before passing colors to ECharts because canvas cannot consume unresolved CSS `var()` strings.
- **Outlook-style Calendar**: Interactive month-view operational calendar with slide-out day task drawer, multi-type event scheduling (Call, Meeting, Training, Downtime), type filtering, and realtime Socket.io sync. Drag-and-drop sequencing is supported within the Task Modal step editor.
- **Command Center Experience**: Premium operations surface with live session telemetry and integrated maker-checker controls.
- **Vocabulary Alignment**: User-facing copy should prefer Hub, Clusters, Personas, Sovereign Admin, Deployed, and Audit Queue. Route/component names may retain legacy implementation terms where that avoids code ambiguity.

---

## 5. Security & Compliance
- **JWT Authentication**: Secure session management with refresh token rotation.
- **Audit Trail**: Every change to tasks, teams, or users is logged with tamper-evident snapshots.
- **Execution Governance**: Every agentic step is filtered through LENS-owned policy evaluation and recorded on the GASTI ledger before execution.
- **Vault-Backed Secrets**: Provider API keys are never exposed in the UI or logs.
- **Vault-Backed Memory and Compression Secrets**: Memory and compression provider credentials are stored in the tenant vault and masked in admin APIs.
- **GASTI DLT Anchoring**: Non-repudiable, deterministic receipts and settlements on Hyperledger Fabric v2.5. Four event families are anchored: task lifecycle transitions, `SESSION_SEALED` Veramo execution capsule VCs, `STEP_SIPOC_LOGGED` process-boundary records, and `AGENT_SPAWNED` lineage records. All other events are persisted in Postgres only.
- **Liveness Heartbeat**: Every completed tool call and explicit heartbeat updates `AgentSession.lastHeartbeatAt`, providing continuous proof-of-liveness that the Focus watchdog monitors every 30 seconds. Heartbeat, cancel, and stale handling are session-key based so parallel step sub-agents do not collapse into the parent task session.
- **Spawn Tree Non-Repudiation**: Sub-agent spawns are anchored to the GASTI ledger (`AGENT_SPAWNED`), ensuring the full delegation chain from human requester through parent session to each step sub-agent is auditable.
- **Event Integrity**: Agent timeline events must be normalized to persisted `AgentEventType` values so governance, signed actions, visual evidence, heartbeats, and log events replay correctly.
- **Workflow Cursor Integrity**: Auto-dispatch is only allowed from saved task sequences, only for ready `AI_AGENT` steps, and only when no active delegation already exists for that step.
- **Capability Setup Governance**: Missing local/MCP/code capabilities produce setup requests instead of silent hardcoding. High-risk capability execution remains subject to tenant policy and audited tool results.
- **Supervision Event Governance**: Session, queue, lease, recovery, and heartbeat supervision events are persisted before Kafka broker publication. Kafka payloads are org-scoped and applied to organization metrics before org-room socket fanout.
- **Provider Cost**: `ProviderUsageService` records token counts, latency, provider, model, and estimated cost using a per-model pricing table (Claude 3/4, GPT-4o, open-source models) with longest-prefix matching for versioned model IDs. Values are estimates, not billing-grade financial records; the pricing table requires periodic review or a live pricing source before use in customer chargeback.
- **Lixedin Public-Safe Projection**: Public Exchange deployment uses signed packages produced from redacted LENS projections. Lixedin never fetches from LENS and does not store private prompts, credentials, memory, salary/private HR data, buyer data, or tenant-only governance internals.

---
**Version**: 2.5.1
**Status**: Aligned to current Agentic Command Center architecture — workflow cursor automation (mode-gated), stale suppression, persistent capability discovery, MCP/local service discovery, self-evolution + SkillOpt/ReflACT, SIPOC DLT anchoring, 3-mode authority model (Manual, Supervised, Autonomous), provider matrix, memory/Kuzu, context engineering, spawn tree, session-key liveness, Focus watchdog, Apache Kafka supervision events, ECharts/Recharts visualization, Workforce module, Gateway/webhook channels, and Lixedin Exchange public PIO / Persona Passport deployment
**Last Updated**: 2026-06-18
