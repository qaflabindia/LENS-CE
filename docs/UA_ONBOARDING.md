# LENS Developer Onboarding Guide

## 1. Project Overview

**LENS** is an enterprise-grade multi-tenant agentic command center where **AI Personas** execute governed work alongside humans under a rigorous **Maker-Checker-Client** workflow paradigm. It unifies task orchestration, step-cursor workflow automation, provider-neutral LLM execution, dynamic MCP tool discovery, a governed skill pool, and an immutable Hyperledger Fabric audit ledger.

### Tech Stack Summary

* **Frontend**: React 18, Vite, Tailwind CSS, TypeScript, Zustand, TanStack Query, Socket.IO client, Lucide Icons.
* **Backend**: Node.js, Express, TypeScript, Prisma ORM, TypeORM, Socket.IO, BullMQ, Redis, PostgreSQL.
* **Agentic Cognition & Runtime**: Provider-neutral LLM abstraction (Anthropic, OpenAI-compatible, Ollama, OpenRouter, Groq, Together, HuggingFace, Google AI), Model Context Protocol (MCP) client & registry, Kùzu embedded graph database, LlamaIndex, Python-based DSPy/GEPA skill-evolution engine.
* **Governance & Trust**: Hyperledger Fabric DLT (Go chaincode), X25519 device trust & sealed storage, Maker-Checker validation, tenant agent policies.
* **Infrastructure & Testing**: Docker, Docker Compose, Vitest, Pytest, Makefile automation.

---

## 2. Core Architecture Layers

The LENS architecture is structured into **18 distinct layers** separating UI, API routing, orchestration services, agent cognition, risk compliance, and distributed ledger anchoring:

```mermaid
flowchart TD
    subgraph UI ["User Interface"]
        WC["Web Client (React SPA)"]
    end

    subgraph API ["API & Gateway Layer"]
        Entry["App Entry & Routing"]
        HTTP["HTTP API & Middleware"]
        GW["Chat Gateway (Slack/Teams/GChat)"]
    end

    subgraph Domain ["Domain Services"]
        PO["Persona Orchestration"]
        WM["Tasks, Clusters & Skills"]
        IT["Identity, Tenancy & Billing"]
        RG["Risk & GRC Module"]
    end

    subgraph Agent ["Agentic Cognition & Runtime"]
        CR["Capability Registry & Handlers"]
        AR["Agent Runtime & LLM Loop"]
        AG["Governance, Memory & Evolution"]
    end

    subgraph Data ["Data & Trust Anchors"]
        DB["PostgreSQL / Prisma (RLS)"]
        Ledger["Fabric Audit Ledger (Go Chaincode)"]
        Kuzu["Kùzu Graph Memory"]
    end

    WC --> Entry
    Entry --> HTTP
    GW --> HTTP
    HTTP --> Domain
    PO --> AR
    WM --> CR
    AR --> CR
    AR --> AG
    AG --> Kuzu
    Domain --> DB
    Domain --> Ledger
```

### Layer Breakdown

1. **[Web Client (React SPA)](../client/src)**: React components, pages, custom hooks, API clients, and state stores located under [`client/src`](../client/src).
2. **[App Entry Points, Build & Deploy](../server/src/app.ts)**: Core bootstrap scripts, entry files ([`server/src/index.ts`](../server/src/index.ts), [`server/src/app.ts`](../server/src/app.ts), [`client/src/main.tsx`](../client/src/main.tsx)), and container infrastructure ([`docker-compose.yml`](../docker-compose.yml)).
3. **[Database Schema & Server Scripts](../server/prisma/schema.prisma)**: Prisma ORM definitions with ~110 models, Row-Level Security (RLS) policies, and database seeding scripts.
4. **[HTTP API & Middleware](../server/src/controllers)**: Express route definitions, controllers, input validation schemas, and tenant/auth middleware.
5. **[Platform Foundation](../server/src/lib)**: Cross-cutting libraries, `AsyncLocalStorage` tenant context, role helpers, and system skills.
6. **[Services: Persona Orchestration](../server/src/services/agent-orchestrator.service.ts)**: Life cycle and scheduling for AI Personas, session tracking, conversation history, and runtime health.
7. **[Services: Tasks, Clusters & Skills](../server/src/services/task.service.ts)**: Core Maker-Checker task mechanics, step-cursor workflow sequencing, and skill pool management.
8. **[Services: Identity, Tenancy & Billing](../server/src/services/auth.service.ts)**: Multi-tenant auth, Razorpay subscription/seat billing, and cryptographic device pairing.
9. **[Services: Exchange, Notifications & Audit](../server/src/services)**: Multi-channel notifications (email, push, SMS), forensic auditing, and Lixedin Exchange hooks.
10. **[Agent Runtime & LLM Providers](../server/src/agents/cognition/tool-call-loop.ts)**: Autonomous execution loop ([`ToolCallLoopRunner`](../server/src/agents/cognition/tool-call-loop.ts)), context compression, and multi-provider streaming.
11. **[Agent Governance, Memory & Evolution](../server/src/agents/governance/agent-governance.service.ts)**: Step acceptance gates, runtime authority modes, Kùzu graph memory, and self-evolution routines.
12. **[Agent Contracts & Capability Registry](../server/src/agents/capabilities/capability.registry.ts)**: Single source of truth for tool schemas ([`taskCapabilityRegistry`](../server/src/agents/capabilities/capability.registry.ts)) and execution handlers.
13. **[Risk & GRC Module](../server/src/risk)**: Governance, Risk, and Compliance frameworks, control mapping, evidence collection, and auditor engagements.
14. **[Chat Gateway & Audit Ledger](../server/src/gateway)**: Human approvals via Slack/Google Chat/Teams, and Hyperledger Fabric Go chaincode integration.
15. **[Operations CLI & Scripts](../server/src/scripts)**: `lens doctor` diagnosis CLI, chaos-testing scripts, and forensic report generators.
16. **[Lixedin Exchange](../lixedin)**: Standalone sub-product for human and AI Persona credential and profile federation.
17. **[Skill Evolution Tooling (Python)](../evolution)**: Offline Python engine using DSPy/GEPA optimization to evolve `SKILL.md` documents from session logs.
18. **[Documentation](../docs)**: Architectural plans, specifications, whitepapers, and guides in [`docs/`](../docs).

---

## 3. Key Concepts & Architecture Invariants

### 1. Maker-Checker-Client Model
Every task in LENS follows a structured governance flow:
* **Maker**: Proposes or drafts the work (can be a human team member or an AI Persona).
* **Checker**: Reviews, validates, and approves the work before completion (typically a human supervisor or designated verification persona).
* **Client**: The end beneficiary or requester who receives the approved deliverable.

### 2. Step-Cursor Workflow Sequencing
Rather than unconstrained LLM execution, tasks are decomposed into discrete, ordered steps managed by [`TaskSequenceService`](../server/src/services/task-sequence.service.ts). An active cursor marks the current step. Advancing the cursor requires explicit step completion evidence validated by [`StepAcceptanceService`](../server/src/agents/governance/step-acceptance.service.ts).

### 3. Provider-Agnostic Cognition
LENS supports multiple LLM providers without lock-in:
* SDK imports are strictly segregated: `@anthropic-ai/sdk` lives only in `server/src/agents/providers/anthropic/` and `openai` lives only in `server/src/agents/providers/openai-compatible/`.
* Provider selection and streaming are unified by [`createAgentProvider`](../server/src/agents/providers/provider.factory.ts).
* Tool definitions are mapped on the fly: Anthropic format uses `input_schema`, while OpenAI-compatible providers use standard `function` definitions.

### 4. Single Source of Truth for Capabilities
Agents never invoke arbitrary functions. All tools must be registered in [`taskCapabilityRegistry`](../server/src/agents/capabilities/capability.registry.ts). Capability names are defined as constants in [`CAPABILITY_NAMES`](../server/src/agents/constants.ts). Tool execution is routed via [`LensCapabilityExecutorService`](../server/src/agents/collaboration/lens-capability-executor.service.ts).

### 5. Persona Authority Modes
Each task executes under one of three strictly governed authority modes:
* `DEFAULT` (Manual): Persona cannot execute mutating tools directly; human acts on suggestions or executes steps.
* `SUPERVISED`: Persona interacts via live agent chat; mutating and high-risk capabilities require human checkpoint confirmation.
* `AUTONOMOUS`: Persona executes permitted capabilities independently within rate, budget, and policy guardrails, driven by the workflow cursor.

### 6. Strict Multi-Tenancy & Row-Level Security (RLS)
Organizations are isolated using PostgreSQL Row-Level Security. In [`server/src/lib/prisma.ts`](../server/src/lib/prisma.ts), tenant-scoped transaction wrappers automatically set the database session variable `app.current_tenant_id`.

### 7. UI Terminology Standards
| Required Term | Prohibited Term | Context |
|---|---|---|
| **Clusters** | Teams | Groupings of users and personas |
| **Personas** | Agents | In all client UI labels and user documentation |
| **Hub** | Dashboard | Persona/skill management interface |
| **Sovereign Admin** | Super Admin | Cross-tenant superuser role |
| **Deployed** | Published / Live | Active skill or persona status |
| **Audit Queue** | Review Queue | Checker task approval list |

---

## 4. Guided Tour: The 15-Step Codebase Walkthrough

```mermaid
flowchart LR
    S1["1. Overview"] --> S2["2. Entry & Wiring"]
    S2 --> S3["3. Data & Tenancy"]
    S3 --> S4["4. Tasks & Workflows"]
    S4 --> S5["5. Capability Registry"]
    S5 --> S6["6. LLM Layer"]
    S6 --> S7["7. Execution Loop"]
    S7 --> S8["8. Interactive Chat"]
    S8 --> S9["9. Governance"]
    S9 --> S10["10. Skills & Memory"]
    S10 --> S11["11. Audit Ledger"]
    S11 --> S12["12. Risk & GRC"]
    S12 --> S13["13. Chat Gateway"]
    S13 --> S14["14. Web Client"]
    S14 --> S15["15. Deploy & Infra"]
```

### Step 1: Project Overview
* **Key Files**: [`README.md`](../README.md), [`CLAUDE.md`](../CLAUDE.md), [`AGENTS.md`](../AGENTS.md)
* **What to learn**: The organization hierarchy (Organization -> Project -> Cluster -> Persona), Maker-Checker-Client principles, authority modes, and coding rules.

### Step 2: Server Entry and Wiring
* **Key Files**: [`server/src/index.ts`](../server/src/index.ts), [`server/src/app.ts`](../server/src/app.ts)
* **What to learn**: How the Node.js process starts, initializes Socket.IO and BullMQ background workers, and how [`app.ts`](../server/src/app.ts) configures middleware (CORS, Helmet, Rate Limiting) and mounts API routes.

### Step 3: Data Foundation and Tenancy
* **Key Files**: [`server/prisma/schema.prisma`](../server/prisma/schema.prisma), [`server/src/lib/prisma.ts`](../server/src/lib/prisma.ts), [`server/src/middleware/auth.middleware.ts`](../server/src/middleware/auth.middleware.ts)
* **What to learn**: Database entities (~110 models), the RLS transaction wrapper setting tenant session variables, and how JWT identity resolves the current tenant context.

### Step 4: Tasks and Step-Cursor Workflows
* **Key Files**: [`server/src/services/task.service.ts`](../server/src/services/task.service.ts), [`server/src/services/task-sequence.service.ts`](../server/src/services/task-sequence.service.ts), [`server/src/services/agent-orchestrator.service.ts`](../server/src/services/agent-orchestrator.service.ts)
* **What to learn**: How tasks transition between states (`TODO`, `IN_PROGRESS`, `SUBMITTED`, `ACCEPTED`, `REJECTED`), how step sequences are ordered, and how agent orchestrators assign tasks to personas.

### Step 5: Capability Registry
* **Key Files**: [`server/src/agents/constants.ts`](../server/src/agents/constants.ts), [`server/src/agents/capabilities/capability.registry.ts`](../server/src/agents/capabilities/capability.registry.ts), [`server/src/agents/capabilities/capability.types.ts`](../server/src/agents/capabilities/capability.types.ts), [`server/src/agents/capabilities/handlers/index.ts`](../server/src/agents/capabilities/handlers/index.ts)
* **What to learn**: The single source of truth for tool definitions, schema contracts, and handler registration patterns.

### Step 6: Provider-Neutral LLM Layer
* **Key Files**: [`server/src/agents/cognition/agent-provider.ts`](../server/src/agents/cognition/agent-provider.ts), [`server/src/agents/providers/provider.factory.ts`](../server/src/agents/providers/provider.factory.ts), [`server/src/agents/providers/anthropic/anthropic-provider.ts`](../server/src/agents/providers/anthropic/anthropic-provider.ts), [`server/src/agents/providers/openai-compatible/openai-compatible-provider.ts`](../server/src/agents/providers/openai-compatible/openai-compatible-provider.ts)
* **What to learn**: How the generic `AgentProvider` interface abstracts streaming chunk events and converts capability schemas to Anthropic or OpenAI function formats.

### Step 7: Agentic Execution Loop
* **Key Files**: [`server/src/agents/cognition/tool-call-loop.ts`](../server/src/agents/cognition/tool-call-loop.ts), [`server/src/agents/collaboration/lens-capability-executor.service.ts`](../server/src/agents/collaboration/lens-capability-executor.service.ts), [`server/src/agents/governance/tool-loop-guardrail.ts`](../server/src/agents/governance/tool-loop-guardrail.ts)
* **What to learn**: The background execution engine that manages LLM iteration turns, executes tools via the dispatcher, and stops loops if repetitive or stagnant patterns occur.

### Step 8: Interactive Agent Chat
* **Key Files**: [`server/src/controllers/workflow-design.controller.ts`](../server/src/controllers/workflow-design.controller.ts), [`server/src/agents/governance/interactive-chat-governance.ts`](../server/src/agents/governance/interactive-chat-governance.ts)
* **What to learn**: The multi-provider streaming façade for real-time human-persona chat, handling real-time tool calls and SSE streams.

### Step 9: Governance and Authority
* **Key Files**: [`server/src/agents/governance/agent-governance.service.ts`](../server/src/agents/governance/agent-governance.service.ts), [`server/src/agents/governance/authority-mode.ts`](../server/src/agents/governance/authority-mode.ts), [`server/src/agents/governance/tenant-agent-policy.service.ts`](../server/src/agents/governance/tenant-agent-policy.service.ts), [`server/src/agents/governance/step-acceptance.service.ts`](../server/src/agents/governance/step-acceptance.service.ts)
* **What to learn**: The gatekeepers ensuring AI Personas cannot violate policy, claim unpermitted tasks, or skip verification steps.

### Step 10: Tool Discovery, Skills, and Memory
* **Key Files**: [`server/src/agents/mcp/mcp-server-registry.ts`](../server/src/agents/mcp/mcp-server-registry.ts), [`server/src/services/skill.service.ts`](../server/src/services/skill.service.ts), [`server/src/agents/self-evolution/self-evolution.service.ts`](../server/src/agents/self-evolution/self-evolution.service.ts), [`server/src/agents/memory/providers/kuzu-memory.provider.ts`](../server/src/agents/memory/providers/kuzu-memory.provider.ts)
* **What to learn**: Loading system and tenant `SKILL.md` documents, dynamically discovering external tools through MCP servers, and querying embedded Kùzu graph memory.

### Step 11: Fabric Audit Ledger
* **Key Files**: [`server/src/ledger/agentic-ledger.service.ts`](../server/src/ledger/agentic-ledger.service.ts), [`server/src/ledger/fabric-gateway-client.ts`](../server/src/ledger/fabric-gateway-client.ts), [`server/src/ledger/chaincode/agentic_ledger.go`](../server/src/ledger/chaincode/agentic_ledger.go)
* **What to learn**: Writing tamper-evident transition trust receipts to Hyperledger Fabric with TLS connections and cryptographic proof hashes.

### Step 12: Risk and GRC Module
* **Key Files**: [`server/src/risk/grc.routes.ts`](../server/src/risk/grc.routes.ts), [`server/src/risk/grc.controller.ts`](../server/src/risk/grc.controller.ts), [`server/src/risk/grc-risk.service.ts`](../server/src/risk/grc-risk.service.ts), [`server/src/risk/grc-anchor.queue.ts`](../server/src/risk/grc-anchor.queue.ts)
* **What to learn**: Managing risk registers, framework controls (SOC 2, ISO 27001), auditor engagements, and async ledger anchoring.

### Step 13: Chat Platform Gateway
* **Key Files**: [`server/src/gateway/gateway.service.ts`](../server/src/gateway/gateway.service.ts), [`server/src/gateway/platform.adapter.ts`](../server/src/gateway/platform.adapter.ts), [`server/src/gateway/adapters/slack.adapter.ts`](../server/src/gateway/adapters/slack.adapter.ts)
* **What to learn**: Processing inbound webhook events from Slack, Google Chat, or Microsoft Teams, and mapping user interactions (approvals, rejections) to task actions.

### Step 14: Web Client Command Center
* **Key Files**: [`client/src/main.tsx`](../client/src/main.tsx), [`client/src/App.tsx`](../client/src/App.tsx), [`client/src/components/layout/Layout.tsx`](../client/src/components/layout/Layout.tsx), [`client/src/lib/api.ts`](../client/src/lib/api.ts), [`client/src/pages/ReviewQueuePage.tsx`](../client/src/pages/ReviewQueuePage.tsx)
* **What to learn**: Client-side routing, JWT and tenant header interception, automatic token refresh, and the Audit Queue interface for Checkers.

### Step 15: Lixedin and Deployment Infrastructure
* **Key Files**: [`lixedin/server/src/app.ts`](../lixedin/server/src/app.ts), [`docker-compose.yml`](../docker-compose.yml), [`Makefile`](../Makefile)
* **What to learn**: Multi-service local setup (PostgreSQL, Redis, BullMQ, Qdrant, Ollama, Fabric Peer), seed execution (`make seed`), and Lixedin Exchange federation.

---

## 5. File Map by Architectural Layer

### Web Client (`client/src/`)
* [`client/src/App.tsx`](../client/src/App.tsx): Root routing tree with role, auth, and tenant guards.
* [`client/src/lib/api.ts`](../client/src/lib/api.ts): Axios/Fetch client with automatic token refresh and tenant header injection.
* [`client/src/components/TaskModal.tsx`](../client/src/components/TaskModal.tsx): Task editor modal covering SIPOC parties, steps, actors, and Maker-Checker roles.
* [`client/src/components/AgentRunConsole.tsx`](../client/src/components/AgentRunConsole.tsx): Observability panel streaming persona tool calls, cost metrics, and ledger receipts.
* [`client/src/pages/ReviewQueuePage.tsx`](../client/src/pages/ReviewQueuePage.tsx): Audit Queue view for human Checkers.

### Server Routing & Controllers (`server/src/controllers/`)
* [`server/src/app.ts`](../server/src/app.ts): Express bootstrap, middleware stack, and router registry.
* [`server/src/controllers/tasks.controller.ts`](../server/src/controllers/tasks.controller.ts): Task creation, updates, delegation, review decisions, and step status.
* [`server/src/controllers/workflow-design.controller.ts`](../server/src/controllers/workflow-design.controller.ts): Multi-provider streaming endpoint for interactive persona chat and workflow authoring.
* [`server/src/controllers/organization.controller.ts`](../server/src/controllers/organization.controller.ts): Tenant lifecycle, default seeding, provider secrets, and licensing.
* [`server/src/controllers/admin.controller.ts`](../server/src/controllers/admin.controller.ts): System configuration, LLM keys, concurrency limits, and forensic certs.

### Core Domain Services (`server/src/services/`)
* [`server/src/services/task.service.ts`](../server/src/services/task.service.ts): Task lifecycle, Maker-Checker states, and step verification.
* [`server/src/services/task-sequence.service.ts`](../server/src/services/task-sequence.service.ts): Execution graphs and step-cursor management.
* [`server/src/services/agent-orchestrator.service.ts`](../server/src/services/agent-orchestrator.service.ts): Runs and schedules AI Personas against pending tasks.
* [`server/src/services/auth.service.ts`](../server/src/services/auth.service.ts): Multi-tenant authentication, session tokens, and domain matching.
* [`server/src/services/device-trust.service.ts`](../server/src/services/device-trust.service.ts): Cryptographic device pairing and X25519 sealed payload downloads.
* [`server/src/services/skill.service.ts`](../server/src/services/skill.service.ts): Discovers and validates `SKILL.md` files for the governed skill pool.

### Agentic Cognition & Runtime (`server/src/agents/`)
* [`server/src/agents/cognition/tool-call-loop.ts`](../server/src/agents/cognition/tool-call-loop.ts): Autonomous LLM reasoning loop.
* [`server/src/agents/collaboration/lens-capability-executor.service.ts`](../server/src/agents/collaboration/lens-capability-executor.service.ts): Tool execution dispatcher.
* [`server/src/agents/governance/agent-governance.service.ts`](../server/src/agents/governance/agent-governance.service.ts): Evaluates whether a persona is permitted to call a tool on a task.
* [`server/src/agents/governance/tool-loop-guardrail.ts`](../server/src/agents/governance/tool-loop-guardrail.ts): Detects thrashing, infinite loops, and repetitive tool invocations.
* [`server/src/agents/capabilities/capability.registry.ts`](../server/src/agents/capabilities/capability.registry.ts): Single source of truth for tool schemas.

### Trust, Risk & Ledger (`server/src/ledger/` & `server/src/risk/`)
* [`server/src/ledger/agentic-ledger.service.ts`](../server/src/ledger/agentic-ledger.service.ts): Anchors audit transactions to the ledger.
* [`server/src/ledger/chaincode/agentic_ledger.go`](../server/src/ledger/chaincode/agentic_ledger.go): Hyperledger Fabric Go chaincode recording state transitions.
* [`server/src/risk/grc-risk.service.ts`](../server/src/risk/grc-risk.service.ts): Risk register, framework controls, and audit findings.
* [`server/src/risk/grc-anchor.queue.ts`](../server/src/risk/grc-anchor.queue.ts): BullMQ queue for async ledger anchoring.

---

## 6. Complexity Hotspots & Safety Guidelines

### Critical Hotspots to Approach Carefully

1. **[`server/src/services/task.service.ts`](../server/src/services/task.service.ts)**
   * **Why it's complex**: Core state machine for tasks, step cursors, Maker-Checker-Client transitions, agent claiming, and notification dispatch.
   * **Safety guideline**: Never bypass `prisma.$transaction` when mutating task state. Ensure all state changes record an audit event and verify the caller's tenant.

2. **[`server/src/controllers/workflow-design.controller.ts`](../server/src/controllers/workflow-design.controller.ts)**
   * **Why it's complex**: Real-time streaming façade bridging both Anthropic and OpenAI-compatible SSE streams with interactive tool-call loops.
   * **Safety guideline**: Do not merge Anthropic and OpenAI response branches; keep them distinct and strictly follow the two-path pattern outlined in `AGENTS.md`.

3. **[`server/src/agents/cognition/tool-call-loop.ts`](../server/src/agents/cognition/tool-call-loop.ts)**
   * **Why it's complex**: Manages token budgets, multi-turn LLM loops, tool call dispatching, context window limits, and loop circuit breakers.
   * **Safety guideline**: Always ensure [`ToolLoopGuardrail`](../server/src/agents/governance/tool-loop-guardrail.ts) evaluates each cycle to prevent unbounded runaway calls.

4. **[`client/src/components/TaskModal.tsx`](../client/src/components/TaskModal.tsx)** & **[`client/src/components/AgentRunConsole.tsx`](../client/src/components/AgentRunConsole.tsx)**
   * **Why they're complex**: Large UI components handling complex interactive forms, WebSocket events, multi-party Maker-Checker workflows, and streaming logs.
   * **Safety guideline**: Decompose logic into sub-components or dedicated custom hooks rather than adding inline state.

5. **[`server/prisma/schema.prisma`](../server/prisma/schema.prisma)**
   * **Why it's complex**: Over 110 models with intricate foreign-key relations, tenant cascading, and RLS dependencies.
   * **Safety guideline**: Never modify schema models without running `npx prisma validate` and creating clean migration files. Always ensure `organizationId` is indexed on tenant-scoped tables.

---

## 7. Next Steps for New Contributors

1. **Verify your local environment**:
   ```bash
   make install
   make up
   make seed
   ```
2. **Run tests**:
   ```bash
   cd server && npm test
   cd ../client && npm test
   ```
3. **Explore the UI**:
   Log in with seeded credentials (see [`docs/GETTING_STARTED.md`](../docs/GETTING_STARTED.md)) and navigate to the **Hub**, **Tasks**, and **Audit Queue**.

