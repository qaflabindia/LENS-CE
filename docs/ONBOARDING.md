# LENS — Onboarding Guide

> Generated from the project knowledge graph (`.ua/knowledge-graph.json`, analyzed 2026-11-05 at commit `5c7a594`, 751 files, 2,269 nodes, 4,719 edges). The graph is one commit behind `e3b5b7e` (security-review fixes touching 45 files); structure is unchanged.

---

## 1. Project Overview

**LENS** is a multi-tenant **agentic command center** where AI **Personas** execute governed work alongside humans under a **Maker-Checker-Client** model. It combines task orchestration, step-cursor workflow automation, provider-neutral LLM execution, MCP/tool discovery, a governed skill pool, and a Hyperledger Fabric audit ledger.

| | |
|---|---|
| **Primary languages** | TypeScript, JavaScript, Python, Go (chaincode), SQL, Prisma |
| **Frontend** | React, Vite, Tailwind CSS, Zustand, TanStack Query |
| **Backend** | Express, Prisma, Socket.IO, BullMQ |
| **Data & infra** | PostgreSQL, Redis, Kafka, Qdrant, Kuzu (graph memory), Hyperledger Fabric, Docker / Compose |
| **AI tooling** | Anthropic + OpenAI-compatible providers (OpenAI, OpenRouter, Groq, Together, Hugging Face, Google AI), Ollama, LlamaIndex |
| **Testing** | Vitest (unit + integration), pytest (evolution tooling) |

**Repo layout at a glance**

```
client/      React SPA (the command center UI)
server/      Express API, agent runtime, Prisma schema, CLI, scripts
lixedin/     Lixedin Exchange sub-product (server, ui, mcp)
evolution/   Python skill-evolution engine
python/      lens_agent helper package
docs/        Specs, whitepapers, plans, runbooks
scripts/     Root operational scripts (Kuzu, Fabric hygiene, DB maintenance)
```

---

## 2. Architecture Layers

The graph identifies 18 layers. Read them roughly bottom-up: **Foundation → Contracts → Runtime → Services → API → Client**.

| # | Layer | Files | What lives here |
|---|---|---|---|
| 1 | **Platform Foundation** | 36 | Prisma singleton, AppError, Socket.IO, JWT, tenant-access, roles, provider-auth utils |
| 2 | **Database Schema & Server Scripts** | 11 | `schema.prisma` (~110 models), RLS policies, seed, maintenance scripts |
| 3 | **Agent Contracts & Capability Registry** | 83 | `constants.ts`, agent types, capability registry + ~55 tool handlers |
| 4 | **Agent Runtime & LLM Providers** | 54 | Tool-call loop, provider factory/adapters, context compression, run control, MCP client |
| 5 | **Agent Governance, Memory & Evolution** | 37 | Governance & authority, step acceptance, memory providers (Kuzu), self-evolution |
| 6 | **Services: Persona Orchestration** | 27 | Agent orchestrator, sessions, loop, focus watchdog, BullMQ queue |
| 7 | **Services: Tasks, Clusters & Skills** | 24 | Task lifecycle, scheduler, skill pool, Skill Forge, workspace explorer |
| 8 | **Services: Identity, Tenancy & Billing** | 19 | Auth, tenant secret vault, provider config, OTP, device trust, entitlements, Veramo DIDs |
| 9 | **Services: Exchange, Notifications & Audit** | 29 | Lixedin outbox/bridge, notifications (email/SMS/APNs), forensic reports |
| 10 | **Chat Gateway & Audit Ledger** | 17 | Slack/Google Chat adapters, Fabric gateway client, Go chaincode |
| 11 | **Risk & GRC Module** | 47 | Risk register, controls, evidence, findings, attestations, ledger anchoring |
| 12 | **HTTP API & Middleware** | 73 | Controllers, routes, auth/upload middleware, request schemas |
| 13 | **App Entry Points, Build & Deploy** | 61 | `index.ts`, `app.ts`, `jobs.ts`, `main.tsx`, Dockerfiles, compose, installers |
| 14 | **Web Client (React SPA)** | 88 | Pages, components, hooks, API client, auth store |
| 15 | **Operations CLI & Scripts** | 44 | `lens doctor` CLI and server ops scripts |
| 16 | **Lixedin Exchange** | 74 | Separate Express/Prisma server, UI and MCP server |
| 17 | **Skill Evolution Tooling (Python)** | 20 | Dataset building, variant optimisation, LLM-judge fitness |
| 18 | **Documentation** | 21 | Design docs, specs, whitepapers, plans |

```
┌──────────────────────── client/ (React SPA) ────────────────────────┐
│  App.tsx routes → Layout.tsx shell → pages → lib/api.ts (JWT+tenant) │
└───────────────────────────────┬──────────────────────────────────────┘
                     HTTP + Socket.IO
┌───────────────────────────────▼──────────────────────────────────────┐
│ server/src/app.ts → middleware (auth, upload) → routes → controllers │
│        │                                     │                        │
│   Domain services (task, orchestrator,  workflow-design.controller   │
│   auth, vault, notifications, GRC…)      (interactive agent chat)    │
│        │                                     │                        │
│   ToolCallLoopRunner ──► LensCapabilityExecutorService ──► handlers  │
│        │                     (governance gates)       (registry)     │
│   createAgentProvider → Anthropic | OpenAI-compatible | Ollama       │
│        │                                                              │
│   Prisma/Postgres · Redis/BullMQ · Kuzu memory · Fabric ledger        │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 3. Key Concepts

**Domain vocabulary** (enforced in UI copy; see `docs/BRAND_STYLE.md` and `CLAUDE.md` §5)
- **Organisation → Project → Cluster → Persona.** Use *Clusters* (not Teams), *Personas* (not Agents) in the UI, *Hub*, *Sovereign Admin*, *Deployed*, *Audit Queue*.
- **Maker-Checker-Client.** Every task has a maker who does the work (human or Persona), a checker who reviews it, and a client who receives it. The Audit Queue is where checkers close the loop.
- **Step-cursor workflow.** A task's saved steps become the run plan, and a cursor advances only when step acceptance verifies completion evidence.
- **Authority modes.** `DEFAULT` (Manual), `SUPERVISED`, `AUTONOMOUS` set how much a Persona may do unattended (`agents/governance/authority-mode.ts`).

**Engineering patterns**
- **Provider-agnostic LLM access.** Code never imports a vendor SDK directly. Go through `createAgentProvider(providerKey, apiKey, settings)`. SDK imports are allowed only in `providers/anthropic/`, `providers/openai-compatible/` and `workflow-design.controller.ts`.
- **Capability registry as the single source of truth.** All tool schemas live in `taskCapabilityRegistry`. Handlers self-register via `handlers/index.ts`. Names come from `CAPABILITY_NAMES` in `constants.ts`. The registry is translated per provider by tool mappers (Anthropic `input_schema` vs OpenAI `function`).
- **Pure dispatcher.** `LensCapabilityExecutorService` validates and routes calls through governance. It never contains tool logic.
- **Tenant isolation.** The auth middleware resolves the effective tenant. `lib/prisma.ts` has tenant-scoped transaction helpers that set the RLS session variable. RLS policies exist (`rls-policies.sql`) but are groundwork and not yet active.
- **Vaulted secrets.** Provider API keys resolve from the tenant secret vault, then default-org env, then global env.
- **Tamper-evident audit.** Capability calls and GRC events are anchored to Hyperledger Fabric through trust anchors. A mock anchor provider is available for dev.
- **Transactional outbox.** Lixedin events are queued in the DB and dispatched asynchronously.
- **Background execution.** Agent runs go through a BullMQ queue with leases, concurrency limits and a focus watchdog for stalled sessions.
- **Governed skill pool.** `SKILL.md` files (system and agent-authored) are loaded by `skill.service.ts`. Self-evolution and the Python `evolution/` engine improve them.

---

## 4. Guided Tour

Follow these 15 steps in order. Each builds on the previous one.

1. **Project Overview** — `README.md`, `CLAUDE.md`
   The product framing (Personas, Maker-Checker-Client, authority modes, skill pool) plus the non-negotiable engineering rules.

2. **Server Entry and Wiring** — `server/src/index.ts`, `server/src/app.ts`
   `index.ts` boots Express, Socket.IO and jobs. `app.ts` installs security middleware and mounts every router, which makes it the map of all server subsystems.

3. **Data Foundation and Tenancy** — `server/src/lib/prisma.ts`, `server/prisma/schema.prisma`, `server/src/middleware/auth.middleware.ts`
   `prisma.ts` is the most-imported file (117 importers). The auth middleware resolves JWT identity, effective tenant and Sovereign Admin status.

4. **Tasks and Step-Cursor Workflows** — `server/src/services/task.service.ts`, `server/src/services/agent-orchestrator.service.ts`
   What work a Persona is asked to do: task lifecycle, step cursor, Maker-Checker-Client transitions, and run orchestration.

5. **Capability Registry** — `capability.registry.ts`, `capability.types.ts`, `handlers/index.ts`, `agents/constants.ts`
   Agents act only through capabilities, and this is where every tool is defined.

6. **Provider-Neutral LLM Layer** — `agent-provider.ts`, `provider.factory.ts`, `anthropic-provider.ts`, `openai-compatible-provider.ts`, `anthropic-tool-mapper.ts`
   One streaming contract with many vendors. Mappers translate registry entries into each tool format.

7. **Agentic Execution Loop** — `cognition/tool-call-loop.ts`, `collaboration/lens-capability-executor.service.ts`, `governance/tool-loop-guardrail.ts`
   Stream → collect tool calls → execute through the dispatcher → feed results back, with a guardrail against runaway loops.

8. **Interactive Agent Chat** — `controllers/workflow-design.controller.ts`, `governance/interactive-chat-governance.ts`
   The interactive counterpart to step 7, and the reference two-path (Anthropic vs OpenAI-compatible) streaming implementation.

9. **Governance and Authority** — `agent-governance.service.ts`, `authority-mode.ts`, `tenant-agent-policy.service.ts`, `step-acceptance.service.ts`
   Role, status and authority checks, tenant provider/model policy, and evidence-based step acceptance.

10. **Tool Discovery, Skills and Memory** — `mcp/mcp-server-registry.ts`, `services/skill.service.ts`, `self-evolution/self-evolution.service.ts`, `memory/index.ts`, `memory/providers/kuzu-memory.provider.ts`
    External MCP tools, the SKILL.md pool, self-authored skills, and Kuzu graph memory.

11. **Fabric Audit Ledger** — `ledger/agentic-ledger.service.ts`, `ledger/fabric-gateway-client.ts`, `ledger/chaincode/agentic_ledger.go`, `ledger/trust-anchor-provider.ts`
    Tamper-evident trust receipts for agent actions.

12. **Risk and GRC Module** — `risk/grc.routes.ts`, `risk/grc.controller.ts`, `risk/grc-risk.service.ts`, `risk/grc-anchor.queue.ts`
    Feature-flagged compliance module, with events anchored to the ledger through BullMQ.

13. **Chat Platform Gateway** — `gateway/gateway.service.ts`, `gateway/platform.adapter.ts`, `gateway/adapters/slack.adapter.ts`, `gateway/gateway.registry.ts`
    Approve, reject, cancel or check status from Slack or Google Chat.

14. **Web Client Command Center** — `client/src/main.tsx`, `App.tsx`, `components/layout/Layout.tsx`, `lib/api.ts`, `pages/ReviewQueuePage.tsx`
    Role-gated routes, the sidebar shell, the JWT/tenant API client, and the Audit Queue that closes the Maker-Checker loop.

15. **Lixedin and Deployment** — `lixedin/server/src/app.ts`, `lixedin/mcp/src/index.ts`, `docker-compose.yml`, `Makefile`
    The Exchange sub-product and the full compose stack, with `make` targets for install, seed, reset and Fabric.

---

## 5. File Map

The most-connected files in each layer (by import/call degree).

### Platform Foundation
| File | Purpose |
|---|---|
| `server/src/lib/prisma.ts` | Prisma singleton + tenant-scoped RLS transaction helpers (117 importers) |
| `server/src/lib/app-error.ts` | `AppError` operational error with HTTP status (41 importers) |
| `server/src/lib/socket.ts` | Socket.IO setup: CORS allow-list, JWT handshake, tenant rooms |
| `server/src/lib/tenant-access.ts` | Sovereign Admin detection and effective-tenant resolution |
| `server/src/lib/jwt.ts` · `roles.ts` | Token sign/verify; role predicates |
| `server/src/utils/provider-auth.ts` | Provider key normalisation, default models and env var names |

### Database Schema & Server Scripts
| File | Purpose |
|---|---|
| `server/prisma/schema.prisma` | ~110 models: orgs, users, tasks, runs, sessions, GRC… |
| `server/prisma/rls-policies.sql` | Tenant RLS policies (groundwork, not active) |
| `server/prisma/seed.ts` | Default orgs, users, role profiles for a fresh install |
| `server/scripts/seed-risk-demo.ts` · `seed-synthetic-data.ts` | Demo and load-test data generators |

### Agent Contracts & Capability Registry
| File | Purpose |
|---|---|
| `server/src/agents/constants.ts` | Provider keys, default models, base URLs, `CAPABILITY_NAMES` (87 importers) |
| `server/src/agents/capabilities/capability.registry.ts` | `taskCapabilityRegistry`, the tool-schema source of truth |
| `server/src/agents/capabilities/capability.types.ts` | Handler, call contract, execution context types |
| `server/src/agents/capabilities/helpers.ts` | `ok`/`fail` result builders + ledger anchoring |
| `server/src/agents/types.ts` | Conversation messages, streaming events, tool-call contracts |
| `server/src/agents/capabilities/handlers/shared-paths.ts` | Workspace roots, path-containment checks, sanitized env |

### Agent Runtime & LLM Providers
| File | Purpose |
|---|---|
| `agents/cognition/tool-call-loop.ts` | `ToolCallLoopRunner`, the background agentic engine |
| `agents/collaboration/lens-capability-executor.service.ts` | Pure dispatcher through governance to handlers |
| `agents/control/agent-run-control.service.ts` | Run leases, turn store, runner construction |
| `agents/collaboration/agent-event-publisher.service.ts` | Lifecycle events → sockets, notifications, timeline |
| `agents/providers/provider.factory.ts` | `createAgentProvider` selects Anthropic / Ollama / OpenAI-compatible |
| `agents/context/compression.service.ts` | Per-tenant context compressor |

### Agent Governance, Memory & Evolution
| File | Purpose |
|---|---|
| `agents/governance/agent-governance.service.ts` | Role, status and authority checks on capability calls |
| `agents/governance/tenant-agent-policy.service.ts` | Allowed providers, models and credentials per tenant |
| `agents/governance/runtime-file-policy.service.ts` | Tracks file I/O per session; enforces policy before submit |
| `agents/memory/index.ts` · `extraction.service.ts` | Memory facade; session digests → durable memories |
| `agents/self-evolution/self-evolution.service.ts` | Agents author and publish improved skills |

### Services
| File | Purpose |
|---|---|
| `services/task.service.ts` | **Core** task lifecycle, step cursor, Maker-Checker-Client, delegation |
| `services/agent-orchestrator.service.ts` | Sessions, dispatch config, scheduling, run lifecycle |
| `services/agent-session.service.ts` | Command Center session index, events, operator actions |
| `services/queue.service.ts` · `focus.service.ts` | BullMQ workers with leases; stall watchdog |
| `services/skill.service.ts` · `skill-forge.service.ts` | SKILL.md pool; prompt-studio → runnable skills |
| `services/scheduler.service.ts` | Recurring task schedules over workdays |
| `services/auth.service.ts` | Signup/OTP, login, refresh/revocation, password reset |
| `services/tenant-secret-vault.service.ts` | AES-encrypted per-org secrets; provider key resolution |
| `services/device-trust.service.ts` | Device pairing, X25519-sealed downloads for mobile |
| `services/notification.service.ts` | In-app, socket and APNs push notifications |
| `services/lixedin-outbox.service.ts` | Transactional outbox to Lixedin |
| `services/forensic-report.service.ts` | Ledger-anchored audit certificates |

### HTTP API & Middleware
| File | Purpose |
|---|---|
| `middleware/auth.middleware.ts` | JWT verification, user checks, effective tenant |
| `controllers/workflow-design.controller.ts` | Multi-provider streaming façade: design chat + `agentChat` |
| `controllers/admin.controller.ts` | Provider CRUD, loop/worker settings, memory config, forensics |
| `controllers/organization.controller.ts` | Tenant listing/creation, agent provisioning |
| `controllers/user.controller.ts` | User CRUD with seat entitlement, bulk import |
| `middleware/upload.middleware.ts` | Multer uploads with allow-lists and limits |

### Chat Gateway & Audit Ledger
| File | Purpose |
|---|---|
| `ledger/agentic-ledger.service.ts` | Writes agent actions to Fabric via trust anchors |
| `ledger/chaincode/agentic_ledger.go` | Go chaincode for state-transition trust receipts |
| `gateway/gateway.service.ts` | Routes chat messages to approve/reject/cancel/status |
| `gateway/adapters/*.adapter.ts` | Slack, Google Chat (signature/token verification) |

### Risk & GRC Module
| File | Purpose |
|---|---|
| `risk/grc.controller.ts` | Frameworks, controls, evidence, findings, risks, engagements |
| `risk/grc-risk.service.ts` | Risk register lifecycle |
| `risk/grc-evidence.service.ts` · `grc-finding.service.ts` | Evidence; findings with verifier-conflict guard |
| `risk/grc-control-test.service.ts` | Control testing with separation-of-duties checks |
| `risk/grc-attestation.service.ts` · `grc-anchor.queue.ts` | Hashed attestations anchored via BullMQ |
| `risk/risk-flag.ts` | Per-tenant enablement, appetite and acceptance band |

### Entry Points, Build & Deploy
| File | Purpose |
|---|---|
| `server/src/index.ts` · `app.ts` · `jobs.ts` | Server boot, router mounting, cron/queue workers |
| `client/src/main.tsx` · `App.tsx` | SPA mount; protected/guest/role-gated routes |
| `docker-compose.yml` | Postgres, Redis, Kafka, API, Qdrant, MCP, client, Ollama, DLT |
| `server/Dockerfile` | Node 20 slim API image with agent baseline deps |
| `Makefile` · `install.sh` · `install-gcp.sh` | Install, seed, reset, Fabric and GCP targets |

### Web Client
| File | Purpose |
|---|---|
| `client/src/lib/api.ts` | Axios client: JWT + tenant headers, refresh-and-retry on 401 |
| `client/src/store/authStore.ts` | Current user, token and role types |
| `client/src/components/layout/Layout.tsx` | Role-aware sidebar shell, theme, help, notifications |
| `client/src/pages/DashboardPage.tsx` · `HomePage.tsx` | Metrics/ECharts; calendar and engagement rooms |
| `client/src/pages/AdminPage.tsx` | Sovereign Admin hub tabs |
| `client/src/pages/ReviewQueuePage.tsx` | Audit Queue for checkers |

### Operations CLI
| File | Purpose |
|---|---|
| `server/src/cli/doctor/index.ts` | `lens doctor`: profile checks, reports, fixes |
| `server/src/cli/doctor/checks/*` | BullMQ, capacity ETA (disk/Redis) and more |

### Lixedin Exchange
| File | Purpose |
|---|---|
| `lixedin/server/src/app.ts` | Lixedin Express app with rate limiters |
| `lixedin/server/src/services/federation.service.ts` | LENS ↔ Lixedin profile federation |
| `lixedin/server/src/controllers/me.controller.ts` | Profile, claims, relationships, messaging |
| `lixedin/mcp/src/index.ts` | MCP server exposing the Lixedin API as tools |

### Skill Evolution (Python)
| File | Purpose |
|---|---|
| `evolution/skills/evolve_skill.py` | Main pipeline: dataset → variants → constraints → fitness |
| `evolution/db/session_miner.py` | Mines completed LENS sessions into eval data |
| `evolution/core/fitness.py` · `constraints.py` | LLM-judge scoring; SKILL.md validity checks |

### Documentation worth reading first
`docs/OVERVIEW.md` → `docs/GETTING_STARTED.md` → `docs/FUNCTIONAL_SPEC.md` → `docs/TECHNICAL_SPEC.md` → `docs/BRAND_STYLE.md` → `docs/SECURE_DESIGN.md`

---

## 6. Complexity Hotspots

These files are rated *complex* and are among the most connected. Changes here ripple widely, so read them closely, run the related tests, and keep diffs small.

| File | Why to be careful |
|---|---|
| `server/src/services/task.service.ts` | **Monolithic** core service: lifecycle, step cursor, Maker-Checker-Client, delegation. 25 importers. |
| `server/src/agents/capabilities/capability.types.ts` | Contract types for every handler (49 importers). Type changes cascade. |
| `server/src/agents/types.ts` | Message/stream/tool-call contracts shared across providers and controllers (49 importers). |
| `server/src/controllers/workflow-design.controller.ts` | Large multi-provider streaming façade, and the reference pattern for new endpoints. Both provider paths must stay in sync. |
| `server/src/agents/cognition/tool-call-loop.ts` | Background engine with governance, intent checkpoints, compaction, retries and evolution prompts. |
| `server/src/app.ts` | Mounts every router and security middleware. Ordering matters. |
| `server/src/services/agent-orchestrator.service.ts` | Run lifecycle and provider dispatch. |
| `server/src/agents/collaboration/lens-capability-executor.service.ts` | Governance gate for every tool call. Must stay a pure dispatcher. |
| `server/src/agents/control/agent-run-control.service.ts` | Leases and turn-store persistence. Concurrency-sensitive. |
| `client/src/components/layout/Layout.tsx` | Role-gated nav for the whole SPA (18 importers). Keep role sets aligned with iOS parity. |
| `server/src/agents/memory/extraction.service.ts` | Memory integrity and extraction-failure recording. |
| `server/src/risk/grc.controller.ts` + GRC services | Separation-of-duties and verifier-conflict guards. Compliance-critical. |

**High fan-in, lower complexity (still change carefully):** `lib/prisma.ts` (117), `agents/constants.ts` (87), `capability.registry.ts` (62), `client/src/lib/api.ts` (51), `capabilities/helpers.ts` (49), `lib/app-error.ts` (41), `middleware/auth.middleware.ts` (30).

---

## 7. First-Day Checklist

1. Read `README.md`, `CLAUDE.md`, and `docs/OVERVIEW.md`.
2. Bring the stack up locally with `docs/GETTING_STARTED.md` (`make` / `install.sh`, then seed).
3. Walk tour steps 2 → 8 in an editor, following imports from `app.ts`.
4. Trace one capability end to end: its handler in `capabilities/handlers/` → registry → executor → governance → ledger anchor.
5. Run the server tests (`vitest`) and `lens doctor` against your local stack.
6. Before writing UI copy, check the vocabulary table in `CLAUDE.md` §5.
