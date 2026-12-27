# LENS Productivity Platform - Technical Specification

## 1. System Architecture Overview
LENS is built as a distributed, multi-tenant web application using a modern TypeScript-first stack.

- **Frontend**: Single Page Application (SPA) built with React and Vite.
- **Backend**: RESTful API built with Node.js and Express.
- **Database**: Relational storage using PostgreSQL with Prisma ORM.
- **Caching/Queue/Event Bus**: Redis for BullMQ agent execution queues, scheduler coordination, and worker concurrency; Apache Kafka for distributed supervision events.
- **Deployment**: Containerized using Docker and orchestrated with Docker Compose.
- **Execution Runtime**: LENS-owned provider-neutral agent loop with a native Anthropic provider and OpenAI-compatible providers for OpenAI, OpenRouter, Hugging Face, Groq, Together, Ollama, Google AI, and custom endpoints.
- **Context Engineering**: Tenant-configurable memory prefetch, session memory extraction, prompt injection, optional context compression, and workflow assistant history management.
- **Workflow Cursor Runtime**: `TaskService.advanceWorkflowCursor` advances saved task sequences. Auto-dispatch of `AI_AGENT` steps is **mode-gated**: only `AUTONOMOUS` mode triggers automatic dispatch; `DEFAULT` and `SUPERVISED` modes leave the step in `READY` state for human action.
- **Persona-Centered Agent Runtime**: `AgentPersona` is the durable work identity; `User` / `agentUserId` is credential, DID, signature, and ledger identity. Custom `AgentPersona` records are **ASI** (skill-pool enforced); built-in provisioned agent users are **AGI** (unrestricted).
- **Durable Wakeup and Run Ledger**: Explicit wakeup requests and heartbeat runs make queued agent work claimable, lockable, executable, loggable, costed, finalized, and releasable through persisted state transitions.
- **Supervision Event Bus**: `SupervisionEventService` persists supervision events, then `SupervisionBrokerService` publishes/applies them through Apache Kafka (`lens.supervision.events`) when configured or in-process fallback otherwise.
- **Capability Discovery Runtime**: Capability handlers self-register through `taskCapabilityRegistry` and are loaded by `discoverCapabilityHandlers()` from `server/src/agents/capabilities/handlers/`.
- **Knowledge Graph Memory**: Optional embedded Kuzu property graph per organization, with graph schema, FTS, vector similarity, entity extraction, community summaries, and Kuzu Explorer support.
- **Lixedin Exchange**: LENS publishes human PIO profiles and Persona Passports through `/api/lix`, `/api/intelligence-exchange`, and the standalone `lixedin/` API/UI/MCP service family. Published packages are public-safe projections, not direct workspace or private task records.
- **Identity**: Veramo (W3C Standard) for agent DID management and verifiable credential scoping.
- **Trust Layer (GASTI)**: Hyperledger Fabric v2.5 for non-repudiable state transitions, multi-agent quorum consensus, and cryptographically anchored Institutional Settlements.
- **Design System**: Custom Tailwind CSS glassmorphic operator UI using Plus Jakarta Sans, Outfit, Lucide icons, Framer Motion, and LENS-owned utility classes. Shadcn/Radix is not a current dependency.

- **Agent Governance Layer**: LENS-owned governance subsystem that enforces org ownership, role/capability checks, task state transitions, provider policy, vault-backed secret resolution, and tool-loop guardrails before any capability executes.
- **Agentic Command Center**: LENS frontend and backend control surface for agent session management, live execution visibility, human checkpoint approvals, event timeline replay, and provider configuration.

---

## 2. System Flows

### 2.1 Program Flow (Request Pipeline)
```mermaid
sequenceDiagram
    participant C as Client (Browser)
    participant M as Middleware (Auth/Tenant)
    participant Ctrl as Controller
    participant S as Service
    participant P as Prisma ORM
    participant DB as PostgreSQL

    C->>M: HTTP Request + JWT
    M->>M: Validate JWT & Extract orgId
    M->>Ctrl: Authorized Request
    Ctrl->>S: Process Business Logic
    S->>P: Query Data (where orgId)
    P->>DB: SQL Query
    DB-->>P: Result Set
    P-->>S: Typed Entity
    S-->>Ctrl: Service Response
    Ctrl-->>C: JSON Response
```

### 2.2 Data Flow Diagram
```mermaid
graph LR
    User((User))
    subgraph Frontend
        LB[Browser/React]
        Store[Zustand Store]
    end
    subgraph Backend
        API[Express API]
        Logic[Business Logic]
        Gov[Agent Governance]
        Loop[Tool Call Loop]
        Mem[Memory + Context]
        LixPub[Lixedin Publisher + Outbox]
        Sup[Supervision Broker]
    end
    subgraph LixedinExchange
        LixAPI[Standalone Lixedin API]
        LixUI[Public Exchange UI]
        LixMCP[MCP Bridge]
    end
    subgraph AgentRuntime
        Factory[Provider Factory]
        Provider[Anthropic / OpenAI-Compatible Provider]
        Cap[Capability Executor]
    end
    subgraph Data
        PG[(PostgreSQL)]
        RD[(Redis/BullMQ)]
        KF[(Apache Kafka)]
        KZ[(Kuzu Graph DB)]
        DLT[(Hyperledger Fabric / GASTI)]
    end

    User -->|Interaction| LB
    LB -->|Dispatch| Store
    LB -->|REST/JSON| API
    API -->|Validation| Logic
    Logic -->|Prisma| PG
    Logic -->|BullMQ Job| RD
    Logic -->|persist SupervisionEvent| PG
    Logic -->|publish supervision signal| Sup
    Sup -->|topic lens.supervision.events| KF
    KF -->|consumer group lens-supervision-metrics| Sup
    Sup -->|OrganizationMetricsService| PG
    Sup -->|SUPERVISION_EVENT| LB
    RD -->|Worker| Loop
    Loop -->|prefetch + compress| Mem
    Mem -->|AgentMemory / pgvector| PG
    Mem -->|Graph memory| KZ
    Loop -->|evaluateTool| Gov
    Gov -->|allowed| Loop
    Loop -->|execute| Cap
    Loop -->|model turn| Factory
    Factory -->|SDK / OpenAI-compatible HTTP| Provider
    Provider -->|tool_use| Loop
    Cap -->|Prisma| PG
    Cap -->|TrustAnchorProvider| DLT
    Logic -->|publish profile/passport projection| LixPub
    LixPub -->|signed public-safe package| LixAPI
    LixAPI -->|public documents + owner views| LixUI
    LixMCP -->|Exchange automation bridge| LixAPI
    PG -->|Result| Logic
    Logic -->|Response| API
    API -->|JSON| LB
    Cap -->|Socket.io| LB
```

### 2.3 Agentic Command Center Flow
```mermaid
sequenceDiagram
    participant Req as Human Client
    participant UI as LENS Command Center
    participant Sch as Fair Scheduler
    participant Orch as AgentOrchestratorService
    participant Q as BullMQ Task Queue
    participant Ctrl as AgentRunControlService
    participant Gov as AgentGovernanceService
    participant Runner as ToolCallLoopRunner
    participant P as AgentProvider
    participant Mem as Memory and Context
    participant Cap as LensCapabilityExecutorService
    participant Trust as TrustAnchorProvider

    Req->>UI: Pick up task and save workflow
    UI->>Sch: Persist task sequence
    Sch->>Sch: advanceWorkflowCursor resolves next READY step
    Sch-->>Orch: Auto-dispatch AI_AGENT step only in AUTONOMOUS mode
    Orch->>Q: Create AgentSession and enqueue BullMQ job
    Q->>Ctrl: Worker picks up job
    Ctrl->>Ctrl: Resolve agent identity and provider credentials
    Ctrl->>Ctrl: Mark AgentSession RUNNING
    Ctrl->>Mem: Prefetch org memory and optional context compressor
    Ctrl->>Runner: run input context
    Runner->>P: Provider turn via configured provider
    P-->>Runner: tool use events
    Runner->>Gov: evaluate tool org role state check
    Gov-->>Runner: allowed blocked or checkpoint
    Runner->>Cap: execute capability call
    Cap->>Cap: Mutate task via TaskService and persist AgentEvent
    Cap->>Trust: Anchor core task state mutation to GASTI
    Cap-->>Runner: AgentCapabilityResult
    Runner->>P: tool result then next provider turn
    P-->>Runner: done no tool calls
    Orch->>UI: Socket.io status tool text and done events
    Orch->>Orch: Mark AgentSession COMPLETED
```

**Parallel step sub-agent flow:** When a parent agent calls `spawnStepAgents`, LENS spawns one sub-agent per step. Each sub-agent receives a unique `sessionKey` with a `:step-XXXXXXXX` suffix and carries `parentSessionId`, `parentAgentDid`, `spawnDepth`, and `stepExecutionId` in its `AgentSession` record. When all sibling step executions reach terminal status, `checkStepAggregation` marks the `TaskRun` COMPLETED and emits `steps:aggregated` to signal the parent session.

**Workflow cursor flow:** When a task is picked up, LENS marks it `IN_PROGRESS`. Saving a workflow sequence creates or updates the active run, reconciles step readiness, and calls `advanceWorkflowCursor`. The cursor leaves human steps in `READY` state, auto-dispatches ready `AI_AGENT` steps through `delegateTaskToAgent` only in `AUTONOMOUS` mode, and records dispatch metadata including `autoTriggered` and `triggeredBy: LENS_WORKFLOW_CURSOR`. The cursor advances again after step completion and after agent submit/approve transitions.

### 2.4 Persona-Centered Durable Execution Model

LENS separates planning identity, execution credentials, and runtime attempts:

| Concept | Responsibility |
|---|---|
| `AgentPersona` | Stable role/runtime/work identity for an AI worker inside an organization. |
| `User` / `agentUserId` | Credential, DID, signature, auth, and ledger identity used to execute or sign. |
| `AgentSession` | One interaction or execution attempt with session continuity and events. |
| `TaskExecutionDelegation` | Authorized assignment contract from a human or workflow cursor to a persona or role. |
| `AgentWakeupRequest` | Durable request to run, created by assignment, schedule, manual action, approval resolution, or comment mention. |
| `AgentHeartbeatRun` | Durable runtime ledger row for a queued/running/finalized execution. |

Target data ownership:

- `AgentPersona` belongs to an organization and owns `orgId`, `name`, `role`, `title`, `status`, `reportsToPersonaId`, `capabilities`, `providerConfig`, `runtimeConfig`, `heartbeatPolicy`, `budgetLimit`, `spendToDate`, `pauseReason`, and `pausedAt`.
- `ClusterPersonaMember` attaches personas to Clusters separately from human `TeamMember` rows, preserving human-human membership semantics while allowing personas to participate in Cluster capacity and review mapping.
- `TaskExecutionDelegation.personaId` targets a known persona when available; `targetAgentRole`, `candidateKind`, and `agentProviderConfigId` remain the role/provider selection surface.
- `AgentSession.personaId` records which persona the session acted as; `agentUserId` remains the DID/auth signer. The session keeps `personaId`, `checkoutSessionId`, `executionLockedAt`, `runtimeConfigSnapshot`, `providerConfigSnapshot`, and `heartbeatRunId`.
- `AgentHeartbeatRun` records `orgId`, `personaId`, `agentUserId`, `taskId`, `delegationId`, `sessionId`, `wakeupRequestId`, `source`, `status`, `contextSnapshot`, `startedAt`, `finishedAt`, `error`, `usage`, `cost`, `sessionBefore`, `sessionAfter`, and `logRef`.
- `AgentRunMetrics` remains the usage and cost source, extended by persona/session linkage for pre-dispatch budget enforcement.

Durable execution flow:

```mermaid
sequenceDiagram
    participant W as "Wakeup Request"
    participant R as "Heartbeat Run"
    participant S as "Agent Session"
    participant T as "Task"
    participant P as "Provider Factory"
    participant C as "Capability Registry"
    participant A as "Audit and Trust"

    W->>R: Create queued run
    R->>S: Claim session
    S->>T: Conditional checkout lock
    S->>P: Resolve provider through factory
    P-->>S: Model/tool events
    S->>C: Execute governed capability
    C->>A: Persist event and trust receipt
    S->>R: Finalize status usage cost logs
    R->>T: Release lock and promote handoff/retry
```

Atomic claim rule:

```text
claim task where status/queueState is claimable
  and checkoutSessionId is null
  and executionLockedAt is null
set checkoutSessionId = session.id,
    executionLockedAt = now(),
    queueState = PICKED_UP,
    session.status = RUNNING
```

Budget gate:

1. Resolve persona budget and pause state.
2. Sum current `AgentRunMetrics` / provider usage for the org, persona, and session scope.
3. If the limit is exceeded, pause the persona and mark the wakeup/run blocked before provider invocation.
4. If allowed, dispatch through the provider-neutral runtime and persist usage after finalization.

Technical rules:
- LENS is the scheduler of record.
- Provider dispatch is controlled by `createAgentProvider(providerKey, apiKey, settings)`.
- Native Anthropic and OpenAI-compatible providers are supported in the agent loop.
- Agent lanes are DOER, REVIEWER, and RECEIVER. Governance enforces role/capability boundaries.
- Authority modes are `DEFAULT` (human-driven, UI label "Manual"), `SUPERVISED` (agent chat, mutating/high-risk caps require checkpoint), and `AUTONOMOUS` (cursor-driven, unattended; restricted to `SLA` tasks with scheduled due-date windows). `DEFAULT` is the schema default.
- Persona identity is not provider identity; providers remain implementation adapters.
- `agentUserId` is the auth/DID signer; `personaId` is the work identity.
- Every capability call passes through `AgentGovernanceService` before execution.
- All tool schemas come from `taskCapabilityRegistry`; runtime code must not duplicate capability schemas.
- Provider SDK imports remain isolated behind provider factory/runtime adapter boundaries.
- Human/agent co-working remains the product center; agent-agent orchestration is a secondary execution pattern.
- `requiresHumanCheckpoint` capabilities (approve_task, reject_task) halt the loop pending human confirmation.
- Memory prefetch is injected into the agent prompt before the tool loop starts; session memory extraction runs on session end.
- Active/completed/failed/skipped workflow steps are locked; future ready/blocked steps can still be changed before execution.
- Task checkout and execution ownership must use conditional updates, not best-effort status checks after provider dispatch.
- Admin stale suppression hides tasks from normal boards/reports without deleting rows or audit history.

---

## 3. Technology Stack

### 3.1 Frontend
- **Framework**: React 18+ (Functional Components, Hooks)
- **Language**: TypeScript 5+
- **Build Tool**: Vite
- **Styling**: Tailwind CSS 3+ with custom LENS glassmorphic utilities (`glass-card`, `glass-input`, `btn-luxury`, `text-luxury-gradient`). Shadcn/UI and Radix UI are not installed in the current client.
- **Design Tokens**: Prefer LENS utility classes (`glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30`) over one-off color values. The dark app background is `#030612`; code/editor panels use `#0a1020`.
- **Typography**: Plus Jakarta Sans for body text and Outfit for headings, imported from Google Fonts.
- **Animations**: Framer Motion
- **State Management**:
    - **Global**: Zustand (for UI state and Auth)
    - **Server State**: TanStack Query (React Query)
- **Icons**: Lucide React
- **Charts**: ECharts via `echarts-for-react`, with Recharts fallback components.
- **Realtime Client**: Socket.io Client

### 3.2 Backend
- **Runtime**: Node.js 20+ LTS
- **Framework**: Express.js
- **Language**: TypeScript 5+
- **ORM**: Prisma 5+
- **Validation**: Zod (Runtime type validation for API requests)
- **Authentication**: JWT (JSON Web Tokens) with Refresh Token rotation
- **Security**: Bcryptjs (Password hashing), Helmet.js, CORS
- **Execution Governance**: LENS-owned policy engine for maker-checker, runtime guardrails, and task-scoped credentials
- **Agentic Security**: LENS-owned security layer for trust establishment, secret hygiene, and auditable task-scoped execution receipts.
- **Agent Providers**: Native Anthropic SDK plus OpenAI SDK pointed at OpenAI-compatible endpoints.
- **Workflow Assistant Providers**: Anthropic native streaming with prompt caching, or OpenAI-compatible streaming for configured non-Anthropic providers.

### 3.3 Database & Infrastructure
- **PostgreSQL**: Primary relational database.
- **Prisma**: Type-safe database client and migration management.
- **pgvector**: Enabled by migration for vector-backed memory/query workflows.
- **Redis**: Persistent storage for session management and scheduler locks.
- **Docker**: Containerization for environment parity.
- **Redis**: Also used as the BullMQ job queue backend for durable agent task execution. Approved infrastructure dependency.
- **Apache Kafka**: Distributed supervision event bus using `kafkajs`, `apache/kafka:3.7.0` in Docker Compose, and the default `lens.supervision.events` topic.
- **Kuzu**: Optional embedded property graph database for organization-scoped agent memory. Data lives under `server/data/kuzu/<orgId>/` by default.
- **Kuzu Explorer**: Development visualizer through `docker-compose.kuzu.yml` and `scripts/kuzu-explore.sh`; defaults to read-only mode at `http://localhost:8000`.
- **Hyperledger Fabric**: DLT foundation in `docker-compose.yml` for GASTI ledger anchoring.
- **Lixedin Service Stack**: `lixedin/server` exposes the standalone Exchange API, `lixedin/ui` exposes public/owner profile routes, and `lixedin/mcp-server` bridges Exchange automation for agents.

---

### 3.4 LLM Provider Matrix
Agent-loop provider selection is implemented in `server/src/agents/providers/provider.factory.ts`. Tenant policy and credential resolution are handled by `TenantAgentPolicyService` and `TenantSecretVaultService`.

| Provider key | Implementation | Default model | Base URL / behavior |
|---|---|---|---|
| `anthropic` | Native `AnthropicAgentProvider` | `claude-sonnet-4-6` | Anthropic Messages API with Anthropic tool mapping |
| `openai` | `OpenAICompatibleAgentProvider` | `gpt-4o` | `https://api.openai.com/v1` |
| `openrouter` | `OpenAICompatibleAgentProvider` | `anthropic/claude-sonnet-4-6` | `https://openrouter.ai/api/v1` plus app-identifying headers |
| `huggingface` | `OpenAICompatibleAgentProvider` | `meta-llama/Llama-3.3-70B-Instruct` | `https://api-inference.huggingface.co/v1` |
| `groq` | `OpenAICompatibleAgentProvider` | `llama-3.3-70b-versatile` | `https://api.groq.com/openai/v1` |
| `together` | `OpenAICompatibleAgentProvider` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | `https://api.together.xyz/v1` |
| `ollama` | `OpenAICompatibleAgentProvider` | `qwen3:4b` (fallback: `phi4:mini`) | `http://localhost:11434/v1`, overrideable by `settings.baseUrl` |
| `google-ai` | `OpenAICompatibleAgentProvider` | `gemini-2.0-flash` | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| custom key | `OpenAICompatibleAgentProvider` | tenant-configured | Requires `settings.baseUrl` |

Provider policy fields include allowed models, selected model, model tier, max tool turns, max runtime, repeated-failure threshold, human checkpoint default, trust receipt requirement, and anchoring failure mode.

**Boundary status:** The core agent run loop is provider-neutral. `server/src/controllers/workflow-design.controller.ts` remains an explicitly documented SDK-bound exception for workflow-design streaming. `server/src/agents/memory/extraction.service.ts` now uses the Anthropic client factory instead of importing the SDK directly, but memory extraction is still Anthropic-specific and should be generalized before claiming provider-neutral memory extraction.

**Usage accounting status:** `ProviderUsageService` records token counts, latency, provider, model, and estimated cost using the per-model pricing table exposed through the admin usage API. The values are still estimates, not billing-grade financial records; the pricing table needs periodic review or a live pricing source before invoices or customer chargeback.

---

### 3.5 Frontend Design Framework
The current client is a custom Tailwind system rather than a packaged component library.

| Area | Implementation |
|---|---|
| Global CSS | `client/src/index.css` imports fonts, defines root colors, base typography, glass utilities, buttons, inputs, gradient text, skeleton shine, and premium scrollbars |
| Tailwind config | `client/tailwind.config.cjs` extends font families and LENS colors; no plugin list is configured |
| Primary visual language | Dark operator cockpit (`#030612`), translucent glass surfaces, primary-accent borders/backgrounds, high-contrast text |
| Core utility classes | `glass-card`, `glass-input`, `btn-luxury`, `text-luxury-gradient`, `skeleton-shine`, `scroll-container-luxury`, `text-primary`, `bg-primary/10`, `border-primary/30` |
| Icons and motion | Lucide React for icons, Framer Motion for transitions |
| Data display | ECharts (`echarts`, `echarts-for-react`, `echarts-stat`) for primary canvas charts, Recharts as fallback/secondary charts, TanStack Query for server state, Socket.io Client for live agent/platform updates |

Chart implementation details:
- `DashboardPage.tsx` and `InsightsPage.tsx` render primary analytical charts with `ReactECharts`.
- `ChartFallback` wraps ECharts views and renders equivalent Recharts components if ECharts render fails.
- `useChartTheme` resolves CSS variables into concrete color strings for ECharts because canvas rendering cannot consume unresolved CSS `var()` values or hex-alpha shorthand directly.

User-facing vocabulary follows the LENS language set: Clusters, Personas, Hub, Sovereign Admin, Deployed, and Audit Queue. Route and database names may retain legacy implementation labels where changing them would be a migration concern.

---

## 4. Core Technical Modules

### 4.1 Multi-Tenant Isolation
The platform uses a "Shared Database, Shared Schema" multi-tenancy model. Isolation is enforced at the Application level:
- **Middleware**: A `protect` middleware extracts `orgId` from the JWT.
- **Row-level logic**: All queries via Prisma include `where: { orgId }` to prevent cross-tenant data leakage.

### 4.2 The Fair Scheduler Engine
The scheduler is an operational service (implemented in `server/src/jobs.ts`, `server/src/services/scheduler.service.ts`, and `server/src/utils/workdayCalculator.ts`) that:
1.  Parses custom notation strings (e.g., `w1`, `m+1`, `m-1`, `q+1`, `a+1`, `d`).
2.  Calculates execution dates accounting for weekends and assignee-specific multi-set holiday calendars (`HolidaySet` and `Holiday` models mapped via `User.holidaySetId` with fallback to tenant `isDefault` holiday set).
3.  Ensures idempotency using schedule request tracking models to regenerate or rollback recurring task sequences.

### 4.3 Maker-Checker Implementation
State transitions are strictly governed by role-based logic in the `TaskService`:
- `PENDING` → `IN_PROGRESS` (Requires `DOER` role)
- `IN_PROGRESS` → `PENDING_REVIEW` (Requires `actualHours` and `actualQty` inputs)
- `PENDING_REVIEW` → `COMPLETED` (Requires `REVIEWER` role)

Maker-checker also governs execution authorization:
- every execution-layer dispatch must identify a `MAKER` or `CHECKER`
- the maker and checker must be distinct actors
- a checker can never approve its own generated lineage where independence is required
- human override remains available for high-risk or policy-sensitive flows

### 4.4 Agent Governance Layer (GASTI)
LENS owns a first-class `AgentGovernanceService` and `TenantAgentPolicyService` integrated with a Hyperledger Fabric v2.5 substrate (GASTI). The policy envelope includes:
- **DLT Anchoring**: Four event families are anchored to the ledger: agent creation (`AGENT_SPAWNED`), task lifecycle transitions (`TASK_CLAIMED`, `TASK_SUBMITTED`, `TASK_APPROVED`, `TASK_REJECTED`), session terminal seals (`SESSION_SEALED` — a Veramo execution capsule VC anchored at session end), and SIPOC step boundaries (`STEP_SIPOC_LOGGED`). All other events are persisted to Postgres.
- **SIPOC Anchoring**: `StepSipocService` writes SIPOC (Supplier→Input→Process→Output→Customer) records at two boundaries of every workflow step — design-time (on sequence save, capturing intent) and execution-time (on step completion, capturing reality). Each SIPOC record is SHA-256 hashed and anchored to the DLT, making every step transition immutably traceable by `stepExecutionId` or `sessionId`.
- **Institutional Quorum**: High-risk actions require multiple agent identities (Doer + Reviewer) to achieve a ledger-verified quorum.
- **Active Watchdog**: Automated real-time monitoring that can intervene (for example, task locking) when a prohibited state or stale/silent session is detected.
- **Settlement**: Final high-value artifacts (e.g. Bank Advices) are cryptographically hashed and anchored to the DLT as "Institutional Settlements."
- **Vault-backed Provider Policy**: Secure secret resolution and model/tier enforcement.



### 4.5 Agentic Command Center
LENS provides a first-class operator experience for agent operations built entirely on LENS-native agent sessions:
- live agent session list and status (QUEUED, RUNNING, WAITING_FOR_TOOL, BLOCKED, COMPLETED, FAILED)
- streamed execution event timeline (tool calls, tool results, text progress, governance blocks)
- human checkpoint approval console (approve_task / reject_task requiring human confirmation)
- agent event audit replay across human and agent actors
- provider configuration for Anthropic and OpenAI-compatible providers (model, allowed models, vault-backed secret, model tier, runtime guardrails)
- session cancel and retry controls
- task sequence publication and agent delegation flow
- **Forensic Audit Center**: Export of cryptographically sealed JSON Audit Certificates for institutional compliance.

Current extension areas:
- Command Center trust drawer for Veramo receipts, Fabric transaction IDs, and ledger history
- provider failover and richer inference routing policy
- analytics and reliability scoring across sessions and providers
- richer briefing/workflow draft workbench panels

### 4.6 Agent Control Plane
LENS owns the full agent execution control plane. There is no external runtime host. The agentic architecture is layered as follows:

| Layer | Folder | Responsibility |
|---|---|---|
| Capabilities | `agents/capabilities/` | LENS-native tool catalog, JSON schemas, role filters, mutability/risk metadata |
| Cognition | `agents/cognition/` | Provider-neutral tool-call loop, multi-turn history, tool result feedback, loop guardrails, context compression handoff |
| Control | `agents/control/` | BullMQ worker entry point, run cancellation, session status transitions, provider credential resolution, loop execution |
| Collaboration | `agents/collaboration/` | Capability dispatch into `TaskService`, session event publishing, Socket.io fanout, signed task/evidence events |
| Coordination | `services/agent-orchestrator.service.ts`, `services/agent-loop.service.ts`, `services/queue.service.ts`, `services/agent-cron.service.ts` | Session orchestration, task dispatch, spawn tree fan-out, G5 step aggregation, queues, cron jobs |
| Governance | `agents/governance/` | Org/task/session/role/state checks, provider policy, vault resolution, repeated-failure guardrails, human checkpoint decisions |
| Providers | `agents/providers/` | Anthropic native provider, OpenAI-compatible provider, provider factory |
| Memory | `agents/memory/` | Provider-pluggable cross-session memory, Kuzu graph memory, session-end extraction |
| Context | `agents/context/` | Optional LLM or LlamaIndex context compression before provider turns |

**Capability catalog:** Capabilities declare allowed roles, whether they mutate task state, risk level, idempotency, and whether a human checkpoint is required.

Current capability families:

| Family | Capability names |
|---|---|
| Task lifecycle | `claim_task`, `submit_task`, `approve_task`, `reject_task`, `request_rework`, `heartbeat`, `log_event`, `hold_task`, `submit_visual_evidence`, `delegate_steps`, `query_tasks` |
| Skills | `skills_list`, `skill_view`, `skill_manage`, `skill_curator` |
| Shared files and reports | `list_shared_files`, `read_shared_file`, `validate_file`, `generate_report` |
| Workflow/context | `analyze_task_context`, `session_search` |
| MCP | `mcp_fetch`, `add_mcp_server`, `list_mcp_tools`, `call_mcp_tool` |
| Connectors | `register_connector`, `use_connector` |
| Workspace/code/local services | `code_read_file`, `code_write_file`, `code_list_directory`, `code_search`, `code_run_script`, `python_environment`, `discover_local_services` |
| Web | `web_fetch`, `web_search` |
| Lixedin Exchange | profile/passport publication, directory, vault, alumni, connection, talent graph, Exchange profile, program, and skill-definition surfaces |
| Governance/setup | `discover_capabilities`, `request_capability_setup` |

**Session identity:** Sessions are keyed by `sessionKey` rather than `taskId`, allowing parallel step sub-agent sessions for the same task. Step sessions append a `:step-XXXXXXXX` suffix. A `taskToSessionKey` reverse index preserves backward compatibility for grand-session `taskId` lookups only. Heartbeat, cancel, completion, and stale handling must operate by exact `sessionKey` for step sessions.

**Provider boundary:** The agent run loop depends on the `AgentProvider` interface and `createAgentProvider`. Provider-specific message/tool mapping is isolated under `agents/providers/`. The workflow design assistant is an explicit multi-provider streaming façade, and memory extraction uses the Anthropic client factory for its current extractor implementation.

**Dynamic handler loading:** `handler-discovery.ts` imports handler files that contain `registerCapability(`, then the registry exposes only the capabilities available to the active role/toolset. Controllers and prompts must not duplicate schemas.

### 4.7 Memory Providers and Knowledge Graph
Memory is selected per organization through `Organization.settings.memoryProvider`, with non-secret config in `memoryProviderConfig` and secret fields resolved from `TenantSecretVaultService`.

| Provider key | Implementation | Storage / behavior |
|---|---|---|
| `lens` | `LensMemoryProvider` | Native Postgres `AgentMemory` rows with SHA-256 content deduplication, access-count tracking, and blended re-ranking at prefetch (relevance 50% + access 30% + recency 20%); fetches top-20, re-ranks to top-10 |
| `honcho` | `HonchoMemoryProvider` | External Honcho service integration |
| `hindsight` | `HindsightMemoryProvider` | External Hindsight memory integration |
| `mem0` | `Mem0MemoryProvider` | External Mem0 memory integration |
| `graphiti` | `GraphitiMemoryProvider` | Graphiti-style fact graph integration |
| `langraph` | `LangGraphMemoryProvider` | LangGraph memory integration |
| `llamaindex` | `LlamaIndexMemoryProvider` | LlamaIndex with pgvector-backed vector store |
| `kuzu` | `KuzuMemoryProvider` | Embedded per-org Kuzu property graph |

Memory lifecycle:
- `MemoryService.prefetch(context)` runs before agent dispatch and injects formatted org memory into the prompt.
- `MemoryService.onSessionEnd(sessionId, context)` extracts reusable learnings from finished sessions.
- Memory provider instances are cached per org and invalidated when admin settings change.
- Secret config fields (`apiKey`, `openaiApiKey`, `auxApiKey`) are stored in the tenant vault, not plain org settings.

Kuzu memory details:
- Each org gets a physically separate database directory under `server/data/kuzu/<orgId>/` by default.
- Node tables: `Memory`, `Entity`, `Community`, and `Session`.
- Relationship tables: `REMEMBERED_IN`, `HAS_ENTITY`, `SIMILAR`, `IN_COMMUNITY`, `PARENT_COMMUNITY`, and `NEXT_MEMORY`.
- Search stack: FTS on memory/entity text where available, OpenAI embeddings for vector similarity, graph expansion, and community summary injection.
- Community rebuild uses similarity scans and union-find clustering, then summarizes communities with an LLM.
- Development explorer: run `./scripts/kuzu-explore.sh [orgId]` or `KUZU_ORG_ID=<orgId> docker compose -f docker-compose.kuzu.yml up`; Explorer listens at `http://localhost:8000` and defaults to read-only mode.

Local `server/data/kuzu` directories are created as organizations use the Kuzu-backed memory provider, so a fresh development checkout may have no graph files until the first Kuzu memory write.

### 4.8 Context Engineering
Context engineering combines prompt construction, memory prefetch, compression, and workflow-assistant history control.

| Mechanism | Source | Behavior |
|---|---|---|
| Agent prompt rendering | `AgentPromptService` and orchestrator dispatch | Builds role-specific prompt plus task context and org memory |
| Memory prefetch | `MemoryService.prefetch` | Adds `## Org Memory` section when memories exist |
| Session digest extraction | `memory/extraction.service.ts` | Reads high-signal `AgentEvent`s and extracts procedural, semantic, and episodic memories |
| Context compression | `agents/context/compression.service.ts` | Per-org compressor selection: `none`, `llm`, or `llamaindex` |
| LLM compressor | `context/compressors/llm.compressor.ts` | OpenAI-compatible auxiliary model; defaults toward Gemini Flash-style low-cost compression when configured |
| LlamaIndex compressor | `context/compressors/llamaindex.compressor.ts` | Tree-summarization style compression using LlamaIndex and OpenAI-compatible credentials |
| Workflow assistant history | `workflow-design.controller.ts` | Caps history to 40 messages, injects task context, streams Anthropic native or OpenAI-compatible responses |

Compression settings live under `Organization.settings.contextCompression` with `compressor`, `threshold`, `config`, and `secretFields`. Admin endpoints mask vaulted secret fields and invalidate compressor cache after updates.

### 4.9 Realtime Synchronization Model

LENS uses Socket.io for all realtime updates. The server maintains two room types per connection:

- `user:{userId}` — private room; receives task mutation events addressed to that user
- `org:{orgId}` — org broadcast room; receives platform heartbeats and anomaly events

The client `SocketService` singleton (`client/src/lib/socket.ts`) connects once per auth context, deduplicates listeners via an internal registry, and re-binds all registered handlers automatically on reconnect. The `useTaskSocket` hook (`client/src/hooks/useTaskSocket.ts`) is the single subscription point for all task mutation events.

#### Task Mutation Events (drive page-level data refreshes)

Emitted by `task.service.ts` via `emitToUser(userId, event, data)` to specific user rooms. `useTaskSocket` registers handlers for all events below; any event in `REFETCH_EVENTS` triggers a silent HTTP refetch of the page's task list (no loading skeleton shown to the user).

| Event | Trigger | Recipients |
|---|---|---|
| `TASK_CREATED` | New task created | Creator · Assignee · Team reviewers · Individual reviewer |
| `TASK_UPDATED` | Status change, claim, submit, approve, reject, hold, cancel, reopen, reassign | Creator · Assignee · Reviewer · Actor (varies by operation — see below) |
| `TASK_SUPPRESSED` | Task staled/hidden | All involved parties; handled in-place (no HTTP refetch) |
| `TASK_SEQUENCE_CONFIGURED` | Workflow steps saved or replaced by agent | All involved parties |
| `TASK_STEP_COMPLETED` | A workflow step execution reached terminal status | Creator · Assignee · Reviewer |
| `TASK_AGENT_DELEGATED` | New delegation lane created on a task | All involved parties |
| `TASK_AGENT_DELEGATION_DISPATCHED` | Delegation sent to agent runtime | All involved parties |
| `TASK_AGENT_DELEGATION_BLOCKED` | Agent delegation blocked by policy | All involved parties |
| `TASK_AGENT_DELEGATION_FAILED` | Agent delegation runtime error | All involved parties |
| `TASK_FEEDBACK_ADDED` | Reviewer or client adds a feedback entry | All involved parties |
| `TASK_RUN_UPDATED` | `TaskRun` state machine transition | All involved parties |

**`TASK_UPDATED` recipient matrix by operation:**

| Operation | Creator | Assignee | Reviewer | Old assignee |
|---|---|---|---|---|
| Task created | ✓ TASK_CREATED | ✓ TASK_CREATED | ✓ TASK_CREATED | — |
| Hold / Cancel / Reopen | ✓ | ✓ | ✓ | — |
| Step completed | ✓ | ✓ | — | — |
| Agent pickup | ✓ | — | ✓ | — |
| Agent approval | ✓ (all CLIENTs in org) | ✓ | — | — |
| Reassign doer | ✓ | ✓ (new) | ✓ | ✓ (old) |
| Reassign reviewer | ✓ | ✓ | ✓ (new) | ✓ (old reviewer) |

#### Agent Session Streaming Events

Emitted by `AgentEventPublisherService` scoped to the org room on every meaningful step. These drive the Agent Command Center's live session panel.

- `status` — session state transitions (RUNNING, BLOCKED, COMPLETED, FAILED)
- `tool_requested` — capability call initiated
- `tool_completed` — capability result returned
- `tool_blocked` — governance denied the call
- `human_checkpoint_required` — loop halted pending human approval
- `text_delta` — provider reasoning text streamed
- `done` — session completed with final summary
- `steps_aggregated` — all step executions under a `TaskRun` reached terminal status; `TaskRun` marked COMPLETED; parent session signalled
- `AGENT_SESSION` — agent session lifecycle event (start / complete / fail); consumed globally by `GlobalAgentIndicator`
- `AGENT_RUN` — per-turn agent activity (tool calls, heartbeat); consumed by `TaskPage` and `AgentCommandCenter` filtered to the active `taskId`

#### Platform Watch Events

Emitted by the Focus service scoped to `org:{orgId}`.

- `PLATFORM_HEARTBEAT` — per-org platform snapshot every 30 s (session health, task/run/step counts, queue depths, cron status, anomalies, next-action predictions)
- `PLATFORM_ANOMALY` — critical-severity anomaly detected (silent session > 15 min, stalled task, queue saturation, overdue cron)

#### Supervision Event Bus

`SupervisionEventService` and `SupervisionBrokerService` provide the distributed supervision path used by Focus, queue recovery, lease management, and organization metrics.

| Component | Responsibility |
|---|---|
| `SupervisionEvent` | Prisma model storing durable supervision events by `orgId`, `eventType`, workflow/task/session/lease IDs, `traceId`, payload, and timestamp |
| `SupervisionEventType` | Session, workflow, task, queue, recovery, lease, and heartbeat signal enum |
| `SupervisionEventService.publish` | Persists the event first, then publishes to the broker |
| `SupervisionEventService.publishTransient` | Applies broker-only transient signals without creating a durable row |
| `SupervisionBrokerService` | Connects to Kafka when `KAFKA_BROKERS` is set, creates/subscribes to the topic, applies organization metrics, and emits `SUPERVISION_EVENT` to org sockets |
| Kafka topic | `lens.supervision.events` by default; configured with `SUPERVISION_EVENTS_TOPIC`, partitions, replication factor, and group ID env vars |
| Fallback mode | If Kafka is not configured or initialization fails, the broker applies events in-process for the current API node |

Kafka messages use `orgId` as the key and include `eventType` and `traceId` headers. The default consumer group is `lens-supervision-metrics`.

#### Notification Events

Emitted by `NotificationService` to `user:{userId}`.

- `notification` — new in-app notification; consumed by `NotificationCenter`, `InboxFloater`, and `NotificationToast`
- `notification_sync` — bulk flush of unread notifications emitted to a socket immediately on connect (catches notifications missed while the user was offline)

#### Per-Page Refresh Behaviour

| Page | On mount | Socket trigger | Polling interval |
|---|---|---|---|
| **Home (Calendar)** | `fetchTasks()` | `TASK_CREATED` + all `REFETCH_EVENTS` → silent `fetchTasks()` | none |
| **Hub / legacy dashboard route** | `fetchTasks()` + `fetchClientRequests()` + `fetchMetrics()` | All `REFETCH_EVENTS` → role-appropriate refetch | none |
| **Task Detail** | `fetchTask()` | All `REFETCH_EVENTS` filtered to `taskId` | none |
| **Agent Command Center** | `refreshCommandCenterIndex()` | All `REFETCH_EVENTS` + `AGENT_RUN` | **4 s** `fetchSessionDetail` (active session only) |
| **Insights** | `fetchInsights(periodDays)` | none | none |
| **Workforce** | multiple slice loads | none | none |
| **Layout (global)** | heartbeat POST | — | **2 min** `POST /users/me/heartbeat` |
| **GlobalAgentIndicator** | — | `AGENT_SESSION` | **1 s** client-only dismiss sweep (no API call) |

All events are also persisted as `AgentEvent` records for audit replay. Multitenancy, maker-checker, and auditability remain entirely inside LENS.

### 4.10 Audit & Logging
- **AuditService**: Intercepts CUD (Create, Update, Delete) operations and snapshots `oldValue` and `newValue` into the `audit_logs` table.
- **SystemLog**: Level-based logging (INFO, WARN, ERROR) for infrastructure-level events.
- **AgentSession / AgentEvent**: Track governed execution sessions and agent activity for replay, stale detection, and maker-checker auditability. Session statuses: QUEUED, RUNNING, WAITING_FOR_TOOL, BLOCKED, COMPLETED, FAILED, STALE, CANCELLED.
- **SupervisionEvent**: Durable distributed-supervision signal table for session, workflow, task, queue, recovery, lease, and heartbeat events before Kafka broker publication.
- **Persisted Agent Events**: The Prisma `AgentEventType` enum must include every event emitted by the loop and capability executor, including governance decisions, signed actions/submissions, visual evidence, heartbeat, policy violations, and normalized log event types (`NOTE`, `PROGRESS`, `BLOCKED`).
- **Liveness heartbeat**: `AgentSession.lastHeartbeatAt` is updated on every completed tool call (`publishToolCompleted`) and on every explicit `heartbeat` capability call (`touchByKey`). Covers both grand sessions and step sub-agent sessions by `sessionKey`.

### 4.11 Focus - Platform Watchdog

LENS (the platform) + Focus (continuous platform attention). Focus is `server/src/services/focus.service.ts` — a static service initialized at boot alongside `AgentLoopService`. It runs a 30-second sweep tick.

**Architecture:** Single `Promise.all` per tick across 16 data sources (15 Prisma queries + 1 BullMQ job-count call). Groups results by `orgId`. Builds a `PlatformSnapshot` per active org. Emits WebSocket events per org and publishes queue/recovery supervision signals through the supervision event bus.

**Layers observed per tick:**

| Layer | Signal |
|---|---|
| Sessions | `RUNNING` heartbeat age (soft warn >10 min, critical >15 min), `QUEUED` wait time, recent `STALE` within 10 min |
| Tasks | `IN_PROGRESS` count; stalled detection (no active session >5 min) |
| Tasks (grouped) | `PENDING_REVIEW`, `BLOCKED`, `ON_HOLD` counts |
| Runs | Running and pending `TaskRun` counts |
| Steps | `ACTIVE`, `READY`, `BLOCKED` `TaskRunStepExecution` counts |
| Queue | BullMQ `waiting` / `active` / `failed` depths |
| Crons | Overdue (>5 min past `nextRunAt`), upcoming (<5 min), recently failed |
| Feed | Last 15 high-signal `AgentEvent`s |
| Anomalies | Cross-layer issues (warn / critical) |
| Next | Predictions: containers about to wake, crons about to fire, reviews pending |

**Socket events emitted:** `PLATFORM_HEARTBEAT` (every tick, per org) and `PLATFORM_ANOMALY` (critical anomalies only, per org).

**Shutdown:** `PlatformWatchdogService.stop()` is called in both SIGTERM and SIGINT handlers.

---

### 4.12 Workflow Cursor and Task Sequence Runtime
The cursor runtime lives primarily in `server/src/services/task.service.ts` and `server/src/services/task-sequence.service.ts`.

| Component | Responsibility |
|---|---|
| `TaskService.advanceWorkflowCursor` | Finds the next executable step for `IN_PROGRESS` / `PENDING_REVIEW` tasks, synchronizes task status, dispatches ready agent steps, and records auto-dispatch failures |
| `TaskSequenceService.ensureRunForTask` | Creates or reuses the active task run for the saved sequence |
| `TaskSequenceService.reconcileRunStepReadiness` | Calculates `READY` vs `BLOCKED` based on dependencies |
| `TaskSequenceService.saveTaskSequence` | Updates future steps without resetting active/completed executions; deletes unretained steps only when no run execution exists |
| `TaskService.completeTaskStep` | Completes human/agent step executions and advances the cursor |

Cursor trigger points:
- task pickup/status update to `IN_PROGRESS`
- workflow sequence save
- workflow step completion
- agent submit
- reviewer approve/rework transitions

Dispatch rules:
- **`AUTONOMOUS` mode only**: auto-dispatch fires for `AI_AGENT` steps. `DEFAULT` and `SUPERVISED` modes leave steps in `READY` and wait for human action.
- Human/non-agent steps remain `READY` and editable in all modes.
- Reviewer agent steps are only auto-spawned when the sequence contains an explicit `REVIEWER`-role step. Setting `reviewerId` on a task does not trigger reviewer auto-spawn; the reviewer acts manually.
- If an active delegation already exists for the step, the cursor does not create a duplicate.
- Dispatch failures are recorded through audit metadata and do not delete the saved workflow.
- When all sequence steps reach terminal status, the `TaskRun` completes; the `Task` remains in `IN_PROGRESS` (or `PENDING_REVIEW` if a review step was active) and notifies the assigned Doer to submit final deliverables and quality actuals (`actualQty`, `actualTime`, narration). Final transition to `COMPLETED` occurs on result submission and review approval.

### 4.13 Capability Discovery and Self-Evolution
The Command Center is expected to discover and compose capabilities rather than hardcode one-off task scripts.

| Mechanism | Implementation | Behavior |
|---|---|---|
| Capability registry | `agents/capabilities/capability.registry.ts` | Single source of truth for schemas, role filters, risk, mutability, idempotency, and checkpoint metadata |
| Handler discovery | `agents/capabilities/handler-discovery.ts` | Imports handler modules from `handlers/` and refreshes the registry when requested |
| Capability executor | `agents/collaboration/lens-capability-executor.service.ts` | Dispatches normalized `AgentCapabilityCall`s to registered handlers |
| Local discovery | `discover_local_services` handler | Inspects Docker containers and listening ports to propose service and MCP candidates |
| MCP registry | `agents/mcp/mcp-server-registry.ts` | Registers MCP servers, lists tools, and invokes tools by server/tool name |
| Session search | `session_search` handler | Retrieves prior session context for conversational persistence |
| Skill curator | `skill_curator` handler and `SkillService` | Reports, previews, and applies active/stale/archive transitions for agent-created skills |
| Self-evolution | `agents/self-evolution/self-evolution.service.ts` | Reviews completed sessions and may create/patch reusable skills only through `skills_list`, `skill_view`, and `skill_manage`. Rate-limited to one run per org per 30 minutes; max 3 LLM turns (`MAX_ITER = 3`). |
| SkillOpt (ReflACT) | `agents/self-evolution/skillopt-engine.service.ts` | Daily batch pipeline: Rollout → Reflect → Aggregate → Select → Gate. Processes accumulated `SKILLOPT_TRAJECTORY` events, derives skill improvement proposals at confidence ≥ 0.70, and gates final mutations behind a `HUMAN_CHECKPOINT_REQUIRED` event requiring operator approval in the UI. |

Self-evolution guardrails:
- save durable procedural knowledge, not one-off task facts
- do not store secrets, credentials, private transcript dumps, or customer data as skills
- use LENS skill frontmatter rules so auto-discovery can find the skill later
- preserve provider neutrality by routing through the provider factory/capability registry
- dynamically discovered extension handlers such as `web_fetch` and `web_search` register through `discoverCapabilityHandlers()` and are exposed through the active registry/toolset view when loaded

---

## 5. API Structure
The API follows RESTful principles with standard HTTP verbs. The following routes are currently mounted in `server/src/app.ts`:

| Route | Purpose |
|---|---|
| `/api/auth` | Authentication and session management |
| `/api/users` | User profile management |
| `/api/tasks` | Task lifecycle — create, assign, delegate, status |
| `/api/teams` | Virtual cluster and resource allocation |
| `/api/organizations` | Tenant-level settings and project mapping |
| `/api/scheduler` | Scheduler configuration and manual triggers |
| `/api/notifications` | In-app notification delivery |
| `/api/projects` | Project management |
| `/api/reports` | Reporting and analytics |
| `/api/agents` | Agent callback contract plus user-authenticated session list/detail/events/cancel/retry |
| `/api/agents/personas` | Agent persona CRUD — list, get, create, update, delete, pause, resume, cluster membership |
| `/api/agent-wakeups` | Wakeup request management — list by task/persona, cancel |
| `/api/admin` | Tenant admin provider configuration, memory provider settings, context compression, forensics, usage analytics, evidence records, and DLT reconstruction |
| `/api/workflow-design` | Workflow assistant chat, saved conversations, and enabled provider list |
| `/api/workforce` | Worker liveness, portfolio, performance reports, exception governance, my-day task view, and notification signal matrix |
| `/api/agent-cron` | Scheduled agent cron job management |
| `/api/agent-memory` | Agent cross-session memory read/write |
| `/api/skills` | System skill CRUD — list, get, create, update, delete (SKILL.md files) |
| `/api/intelligence-exchange` | Exchange profiles, owned assets, connections, programs, and skill definitions |
| `/api/lix` | Lixedin profile, Persona Passport, vault, employment, skills, alumni, connection, and talent graph operations |
| `/api/licenses` | License management |
| `/api/toolsets` | Toolset management — list, enable, disable (admin only) |
| `/api/tools-hub` | Tools Hub admin — MCP server registry, tenant vault keys, provider config list |
| `/api/workspace` | Workspace file operations — list roots, list directory, download, upload, delete, rename |
| `/api/gateway` | Inbound webhook bindings — Slack, Telegram, WhatsApp, Teams, Google Chat |
| `/api/platform` | Platform watchdog snapshot, dashboard metrics, and dashboard rollup |
| `/api/agent-personas` | Persona management alias used by current client surfaces |
| `/api/subscriptions` | Subscription management |

**Agent callback surface** (`/api/agents/tasks/:taskId/*`):
- `POST /claim` — agent claims a task (DOER)
- `POST /submit` — agent submits completed work (DOER)
- `POST /approve` — agent approves submitted work (REVIEWER)
- `POST /reject` — agent rejects submitted work (REVIEWER)
- `POST /events` — agent logs a task event
- `POST /violations` — agent logs a blocked runtime/provider/governance violation

**Task workflow and suppression surface** (`/api/tasks/:id/*`):
- `GET /sequence` — fetch the saved task sequence and run state
- `PUT /sequence` — save workflow steps and advance the workflow cursor when executable
- `GET /agent-options` — list candidate personas/providers for delegation
- `POST /delegate-agent` — manually delegate where policy permits; cursor automation uses the same service path
- `GET /agent-delegation` — inspect active delegation state
- `POST /agent-delegation/control` — control a delegated agent session
- `POST /steps/:stepExecutionId/complete` — complete a workflow step and advance the cursor
- `POST /stale` — admin-only stale suppression; hides from normal displays without deletion

**Current agent session surface:**
- `GET /api/agents/sessions` — list sessions by org
- `GET /api/agents/sessions/:id` — session detail, including ledger history
- `GET /api/agents/sessions/:id/events` — event timeline
- `POST /api/agents/sessions/:id/cancel` — cancel a running session
- `POST /api/agents/sessions/:id/approve-checkpoint` — approve a blocked human checkpoint and requeue the run
- `POST /api/agents/sessions/:id/retry` — retry a failed or cancelled session

**Admin provider, memory, and context surface:**
- `GET /api/admin/agent-providers` — list tenant provider configs and secret presence
- `PUT /api/admin/agent-providers` — upsert provider config and optional vaulted secret
- `DELETE /api/admin/agent-providers/:providerKey` — delete provider config
- `GET /api/admin/agent-loop` — get agent-loop policy and worker concurrency
- `PATCH /api/admin/agent-loop` — update agent-loop policy and worker concurrency
- `GET /api/admin/memory-settings` — get selected memory provider and masked config
- `PATCH /api/admin/memory-settings` — update memory provider/config and vaulted secret fields
- `GET /api/admin/context-compression` — get selected compressor and masked config
- `PATCH /api/admin/context-compression` — update compressor/config and vaulted secret fields
- `GET /api/admin/forensics/tasks/:taskId/certificate` — export institutional audit certificate
- `POST /api/admin/governance/tasks/:taskId/reconstruct` — reconstruct task state from GASTI ledger history
- `GET /api/admin/usage?days=N` — rolling usage analytics: daily token/cost series, per-model breakdown, and pricing table
- `GET /api/admin/usage/session/:sessionKey` — per-session turn-level token and cost receipts
- `GET /api/admin/evidence` — evidence records (`VISUAL_EVIDENCE_SUBMITTED` events) for first-class reporting

**Workforce surface** (`/api/workforce`):
- `GET /workforce/liveness` — per-worker liveness (ACTIVE/IDLE/OFFLINE), worksite, open task count (all roles)
- `GET /workforce/portfolio` — on-site/remote/hybrid headcount breakdown (admin only)
- `GET /workforce/performance` — 30-day completion, error, feedback, and efficiency metrics per worker (admin only)
- `GET /workforce/my-day` — today's scheduled and in-progress tasks for the authenticated user
- `GET /workforce/exceptions` — tasks flagged with an error type for supervisory review (admin only)
- `GET /workforce/notification-signals` — 30-day notification signal matrix with read-rate per type (admin only)
- `PATCH /workforce/users/:userId/worksite` — update a worker's worksite type (admin only)

**User provisioning surface:**
- `POST /api/users/batch` — bulk create up to 100 users in one request; returns per-row created/failed results with HTTP 207

**LENS Lixedin surface** (`/api/lix`):
- `POST /auth/sso-token` — issue Exchange SSO token for the authenticated LENS user
- `GET|PUT /profile`, `POST /profile/publish`, `POST /profile/unpublish` — manage and publish the current user's Lixedin profile
- `GET /profile/:did`, `GET /directory` — resolve public-safe profiles inside the authenticated tenant context
- `GET /personas`, `GET /personas/:personaId`, `PUT /personas/:personaId/passport`, `POST /personas/:personaId/publish|unpublish` — manage Persona Passport projection and publication
- `/vault`, `/employment`, `/skills`, `/alumni`, `/connections`, `/talent-graph`, `/org/:orgId/*` — credential vault, employment, skills, alumni, relationship, talent graph, corporate profile, and internal opportunity flows

**Intelligence Exchange surface** (`/api/intelligence-exchange`):
- `/profiles` — Exchange profile directory, owner profile, assets, and connections
- `/programs` — create, preview, test, update, and publish Exchange programs
- `/skills` — create, test, execute, update, and publish Exchange skill definitions

**Standalone Lixedin Exchange API** (`lixedin/server/src/app.ts`):
- `/api/auth` — Exchange authentication
- `/api/ingest/v1` — signed publication ingest from LENS publisher/outbox
- `/api/public` — public profile/passport document resolution
- `/api/me` — owner profile routes for authenticated Exchange users
- `/api/admin` — Exchange administration routes

**Standalone Lixedin Exchange UI** (`lixedin/ui/src/main.tsx`):
- `/sign-in`, `/sign-up`, `/sso` — owner authentication and LENS SSO entry
- `/me` — owner profile management
- `/:handle?` — public profile/passport document route

**Deleted routes (no longer exist):**
`/api/runtime`, `/api/runtime-registry`, `/api/runtime-gateways`, `/api/provider-profiles`, `/api/runtime-violations`, `/api/runtime-diagnostics`, `/api/runtime-recovery`, `/api/execution-policies`

---

## 6. Development & Deployment
- **Environment**: `.env` files manage secrets and connection strings.
- **Migrations**: `npx prisma migrate dev` for schema updates.
- **Build Process**:
    - Frontend: `npm run build` generates static assets in `/client/dist`.
    - Backend: `npm run build` compiles TS to JS in `/server/dist`.
- **Infrastructure**: `docker-compose.yml` defines LENS PostgreSQL/Redis/API/client, Apache Kafka (`lens_kafka`) for supervision events, the standalone Lixedin PostgreSQL/API/UI/MCP service family, and the Hyperledger Fabric DLT foundation (`orderer`, peers, CAs, CouchDBs). Redis serves both session management and BullMQ agent task queuing.
- **Kafka Operations**: API containers receive `KAFKA_BROKERS`, `SUPERVISION_EVENTS_TOPIC`, `SUPERVISION_EVENTS_GROUP_ID`, `SUPERVISION_EVENTS_PARTITIONS`, and `SUPERVISION_EVENTS_REPLICATION_FACTOR`. Doctor checks verify broker reachability, expected topics, consumer lag, and Kafka data directory size.
- **Agent Execution**: LENS owns the full agent execution stack. No external runtime is required. The `agents/` framework handles provider invocation, capability execution, governance, and session lifecycle entirely in-process.
- **Provider Extension**: Add providers by implementing `AgentProvider` or by routing through `OpenAICompatibleAgentProvider` with a provider key/base URL. Governance, capabilities, and the cognition loop should not need provider-specific changes.
- **Kuzu Explorer**: Use `./scripts/kuzu-explore.sh --list` to inspect available org graph directories, then `./scripts/kuzu-explore.sh <orgId>` to launch the read-only Explorer. A graph directory exists only after a Kuzu-backed memory provider has written data.
- **Lixedin Exchange**: The LENS API publishes profile/passport projections through `/api/lix` and Exchange-facing outbox flows; the standalone `lixedin/server` service ingests signed public-safe documents and serves the `lixedin/ui` public and owner routes.

---
## 7. Structural Change Log (2026-04-27)

### 7.1 Tech Changes
- `DONE`: Self-signup privilege hardening. Public registration no longer accepts `ADMIN` role at backend validation and registration UI.
- `DONE`: Authentication integrity hardening. `protect` now blocks inactive users (`isActive === false`).
- `DONE`: Removed legacy OpenClaw base URL defaults and runtime health checks.
- `DONE`: Org-scoped Prisma reliability fixes in critical task/team update paths where non-unique `findUnique/update` shapes were used.

### 7.2 Logic Changes
- `DONE`: Insights accuracy variance logic no longer uses invalid `prisma.task.fields.standardQty`; variance is computed from completed-task dataset.
- `DONE`: Batch task status update logic now applies org-scoped guarded updates (`updateMany`) and refetches only updated rows.

### 7.3 Remaining Structural Hardening
- `DONE`: Removed legacy Docker socket dependencies and gated managed control behind explicit tenant policy.
- `DONE`: Hardened `restrictTo` middleware path to return `401` when `req.user` is missing.
- `DONE`: Introduced shared `TeamResolverService` for notification-intelligence while preserving existing resolver contracts in other tiers.

### 7.4 SLA Sequence and Recurrence Integrity (2026-04-29)
- `DONE`: Recurring schedule assignment notification normalized to one canonical first-assignment signal instead of per-occurrence fanout (`SchedulerService.createSchedule` -> `NotificationService.notifyFirstAssignment` once for the origin task).
- `DONE`: Task-sequence dependency graph persisted with explicit dependency metadata (`dependsOnStepId`, `dependsOnStepIds`, `blockedBy`) and normalized during sequence save.
- `DONE`: Run-step readiness engine added to reconcile `READY` vs `BLOCKED` from prerequisite completion and enable parallel branch activation.
- `DONE`: Task run transitions now enforce prerequisite blocking and no longer advance by linear order-only next-step logic.
- `DONE`: Coverage added for recurring-notification normalization and recurring-template parallel-dependency execution gate.

### 7.5 Agentic Architecture Alignment (2026-05-15)
- `DONE`: Documented full LLM provider matrix, including Anthropic native and OpenAI-compatible providers.
- `DONE`: Documented memory provider matrix and Kuzu knowledge graph implementation.
- `DONE`: Documented context engineering stack: memory prefetch, session extraction, compression, and workflow assistant context handling.
- `DONE`: Replaced stale Shadcn/Radix design claim with the actual custom Tailwind glassmorphic design framework.
- `DONE`: Corrected agent callback route documentation from `/governance-events` to `/violations`.
- `DONE`: Documented current provider-boundary exceptions so they are visible technical debt rather than hidden drift.

### 7.6 Trust, Analytics, Evidence & Workforce (P3/P4) (2026-05-15)
- `DONE`: Provider boundary hardened — `extraction.service.ts` moved behind `createAnthropicClient()` factory; `workflow-design.controller.ts` boundary exception documented.
- `DONE`: `provider-usage.service.ts` replaced hardcoded stub with full per-model pricing table (Claude 3/4, OpenAI, open-source); longest-prefix match for versioned model IDs; `calculateEstimatedCost` promoted to public static; `getPricingTable()` added for admin UI.
- `DONE`: Admin usage analytics endpoints added — `GET /admin/usage` (daily series + model breakdown), `GET /admin/usage/session/:sessionKey` (per-turn receipts), `GET /admin/evidence` (first-class evidence record reporting).
- `DONE`: `AgentRunConsole` extended with Task Context Strip, Workflow Draft, Agent Briefing, Available Capabilities, Visual Evidence panels, and `RunReceiptsDrawer` for per-session cost/token verification.
- `DONE`: AdminPage "Usage & Cost" tab added with rolling analytics panel, pricing table, and evidence records.
- `DONE`: `WorksiteType` enum (`ONSITE / REMOTE / HYBRID`) added to schema; `User.worksiteType` and `User.lastSeenAt` fields added via migration `20260515210000_add_user_worksite_fields`.
- `DONE`: `WorkforceService` implemented — liveness computation (Active ≤4h / Idle ≤24h / Offline), portfolio breakdown, 30-day performance metrics (efficiency = completed ÷ (completed + errors)), per-user My Day, exception list, notification signal matrix.
- `DONE`: `/api/workforce` surface mounted with 7 endpoints covering liveness, portfolio, performance, my-day, exceptions, notification signals, and worksite update.
- `DONE`: `POST /api/users/batch` bulk provisioning endpoint added (up to 100 users, per-row 207 results).
- `DONE`: `WorkforcePage` added to frontend — 5-tab UI (Liveness, Performance, Portfolio, Exceptions, My Day); "Workforce" nav item added to Layout for all roles; `/workforce` route wired into `App.tsx`.
- `DONE`: Route table and admin/workforce/user-provisioning surfaces added to this spec.

### 7.7 Workflow Cursor, Stale Suppression, and Persistent Discovery (2026-05-26)
- `DONE`: Workflow save now creates/updates executable runs and advances `TaskService.advanceWorkflowCursor`.
- `DONE`: Ready `AI_AGENT` steps auto-dispatch from the cursor; human steps remain ready/editable; active/completed terminal steps are locked.
- `DONE`: Agent submit/approve/step-complete paths advance the cursor so the next saved step starts without manual delegation.
- `DONE`: Admin stale suppression added through `Task.staleAt`, `staleById`, `staleReason`, and `POST /api/tasks/:id/stale`; normal boards, reports, workforce views, and Focus task counts suppress stale tasks.
- `DONE`: Capability handler auto-discovery added through `discoverCapabilityHandlers()` and self-registration in the registry.
- `DONE`: MCP registration/list/call, local Docker/port discovery, code workspace tools, session search, and skill curator capabilities documented.
- `DONE`: Self-evolution review added with skill-only capability guardrails and no-secrets/no-transcript-dump constraints.

### 7.8 Infrastructure, Skills, and Workflow Fixes (2026-06-06)
- `DONE`: `install.sh` one-command local launcher added — hardware sizing check, env validation, Docker build/start, Postgres wait, migrate, seed.
- `DONE`: `install-gcp.sh` GCP Compute Engine launcher added — VM provisioning, firewall rules, Docker install, docker compose build/up, migrate, seed, `lens-docker.service` systemd auto-start.
- `DONE`: `Makefile` updated with `install`, `install-gcp`, `seed`, `reset`, `dev-up`, `dev-down`, `fabric-up`, `fabric-down`, `prune-chaincode-images` targets.
- `DONE`: Skills `dist/` copy fixed — skills are now copied into `server/dist/skills/` at build time; Docker volume mount updated to point at `dist/skills/` so container sees compiled skill files.
- `DONE`: `db-workspace` skill added — PostgreSQL tenant-scoped workspace operations via Python/psycopg2 in the `tenant_{orgId}` schema.
- `DONE`: `gmail-campaign` skill added — personalised HTML email campaigns via Gmail MCP with DB recipient list support.
- `DONE`: 4 agentic flow correctness fixes: cursor auto-advance after step completion, reviewer sub-agent spawn gated on explicit REVIEWER step (not just `reviewerId`), skill-pool checkpoint resume flow, checkpoint save on turn exhaustion.

### 7.9 Code-Verified Accuracy Fixes (2026-06-06)
- `DONE`: Authority modes aligned to 3 canonical modes — stored values are `DEFAULT` (UI label: Manual), `SUPERVISED`, and `AUTONOMOUS`. Legacy `EDIT` mode eliminated per zero-shim rule.
- `DONE`: Focus service data-source count corrected from "17" to "16" (15 Prisma queries + 1 BullMQ job-count call in the single `Promise.all` tick).
- `DONE`: `WAITING_FOR_TOOL` session status added — present in schema enum, missing from all documentation.
- `DONE`: Self-evolution rate limit and SkillOpt documented — `SelfEvolutionService` runs max once per org per 30 min with `MAX_ITER=3`; `SkillOptEngineService` (ReflACT pipeline) runs daily and gates skill mutations behind human checkpoint.
- `DONE`: GASTI DLT anchoring clarified — four event families anchored: `AGENT_SPAWNED`, task lifecycle, `SESSION_SEALED` (Veramo capsule VC), and `STEP_SIPOC_LOGGED`. `StepSipocService` documented.
- `DONE`: `LensMemoryProvider` implementation detail added — blended re-ranking (relevance/access/recency), top-20 → top-10, SHA-256 dedup.
- `DONE`: Dynamic extension capability language aligned — `web_fetch`/`web_search` handlers register through discovery and surface through the active registry/toolset view when loaded.
- `DONE`: API route table, capability catalog, and Node/Ollama version corrections from previous session (§7.8) retained.

### 7.10 Lixedin Exchange Alignment (2026-06-18)
- `DONE`: Lixedin Exchange documented as a standalone API/UI/MCP service family plus LENS publication surfaces.
- `DONE`: API route table expanded for `/api/lix`, `/api/intelligence-exchange`, `/api/licenses`, `/api/platform`, `/api/agent-personas`, and `/api/subscriptions`.
- `DONE`: Standalone Exchange routes documented: `/api/auth`, `/api/ingest/v1`, `/api/public`, `/api/me`, `/api/admin`, `/sign-in`, `/sign-up`, `/sso`, `/me`, and `/:handle?`.
- `DONE`: Public-safe projection boundary documented for PIO profiles and Persona Passports.
- `DONE`: Design vocabulary and token guidance aligned to Clusters, Personas, Hub, Sovereign Admin, Deployed, Audit Queue, `glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30`, `#030612`, and `#0a1020`.

### 7.11 Kafka and Visualization Coverage (2026-06-18)
- `DONE`: Apache Kafka supervision event bus documented across architecture, data flow, realtime synchronization, audit/logging, development/deployment, and operational doctor checks.
- `DONE`: `SupervisionEventService`, `SupervisionBrokerService`, `SupervisionEvent`, `SupervisionEventType`, topic defaults, group defaults, headers, org-keying, and in-process fallback documented.
- `DONE`: ECharts primary charting and Recharts fallback coverage documented for Dashboard/Insights, `ChartFallback`, and `useChartTheme`.

---
**Version**: 2.0.1
**Status**: Active - aligned to workflow cursor automation, stale suppression, persistent capability discovery, MCP/local service discovery, self-evolution + SkillOpt/ReflACT, SIPOC/GASTI anchoring, multi-provider agent execution, memory providers, Kuzu graph memory, context compression, spawn tree, heartbeat/session-key lifecycle, Focus platform watchdog, Apache Kafka supervision events, ECharts/Recharts visualization, usage analytics, evidence reporting, workforce management, Lixedin Exchange publication, and one-command install launchers
**Last Updated**: 2026-06-18
