# LENS reference

Features, set-up options, commands and architecture notes. New here? Start with the [README](../README.md).

## Features

- **Multi-tenant Architecture** — Organisation → Project → Cluster → Persona hierarchy
- **Task Management** — 7 task types (SLA, Ad-hoc, Project, Call, Meeting, Training, Downtime)
- **Workflow Cursor** — Saved workflow steps become the run plan; in **Autonomous** mode `AI_AGENT` steps auto-dispatch step-by-step; **Supervised** and **Manual** modes require explicit human delegation
- **Agent Authority Modes** — `DEFAULT` (human-driven, UI label "Manual") · `SUPERVISED` (agent chat, high-risk caps require checkpoint) · `AUTONOMOUS` (unattended, cursor-driven)
- **Persona Hub** — Unified admin view with Human/AI segmented control; Human personas (DOER/REVIEWER/CLIENT/ADMIN) and AI personas (DOER/REVIEWER only, no login); built-in provisioned agents shown as read-only
- **AGI / ASI Skill Pool** — Built-in agent personas are AGI (unrestricted skill access); custom `AgentPersona` records are ASI (admin-assigned skill whitelist enforced at runtime; loop halts on pool violation, checkpoint saved for resume)
- **Fair Scheduler** — Automated task generation with custom notation (`w1`, `m+1`, `Q-1`, etc.)
- **Outlook-style Calendar** — Interactive month-view calendar with slide-out day task drawer, multi-type event scheduling (Call, Meeting, Training, Downtime), type filtering, and realtime Socket.io sync
- **Role-based Dashboards** — Doer, Reviewer, Client, Admin views
- **Cluster Management** — Virtual resource clusters with allocation and reviewer mapping
- **Reports & Analytics** — Daily work, efficiency, task summary reports
- **Realtime Sync** — Socket.io push architecture: task mutation events (`TASK_CREATED`, `TASK_UPDATED`, `TASK_SUPPRESSED`, and 8 others) delivered instantly to all involved parties (creator, assignee, reviewer); calendar, dashboard, task detail, and agent command center update silently without skeleton flash; in-app notification toasts and bell; platform heartbeat and anomaly events every 30 s
- **Premium UI** — Full glassmorphic dark-mode design system
- **Agentic Command Center** — Provider-neutral control surface with task-scoped capabilities, session events, Veramo DIDs, GASTI trust receipts, governance checkpoints, and skill pool enforcement
- **Skills Hub** — 150+ system skills; `db-workspace` (PostgreSQL tenant tables) and `gmail-campaign` (personalised HTML email via Gmail MCP) included
- **Persistent Capability Discovery** — Registered capability handlers, MCP tools, local services, shared files, sessions, and reusable skills discovered during agent runs
- **Agent Self-Evolution** — Finished sessions can curate durable procedural learnings into reusable org skills under skill-only guardrails
- **Turn-exhaustion Continuity** — Checkpoint saved when turn budget runs out; Autonomous mode auto-continues; Supervised/Manual humans can re-delegate to resume
- **Skill Pool Halt / Resume** — ASI personas blocked on an out-of-pool skill get a checkpoint; admin adds the skill to the persona; human clicks **Resume from Checkpoint**
- **Lixedin Exchange** — Standalone public professional network for portable PIOs and Persona Passports, fed by LENS public-safe projections, signed publication packages, durable outbox retry, public search, relationships, content, messaging services, and an owner/public React UI
- **Workspace + Tools Hub** — Admin-governed toolsets, provider configs, workspace file access, MCP discovery/calls, and reusable runtime capabilities exposed through the Agentic Command Center

---

## Technology Stack

### Frontend
- React 18+ with TypeScript · Vite · Tailwind CSS (glassmorphic design system) · Framer Motion · TanStack Query · Zustand · ECharts/Recharts visualization

### Backend
- Node.js 20+ · Express.js · Prisma ORM · PostgreSQL 15 (pgvector enabled) · Redis (BullMQ) · Apache Kafka supervision event bus · JWT authentication · LENS Secret Vault · Veramo DID/VC · Hyperledger Fabric v2.5 (GASTI trust layer)

### DevOps
- Docker + Docker Compose · Ubuntu 22.04 on GCP · `install.sh` (local) · `install-gcp.sh` (cloud)

---

## Quick Start — Local Docker

```bash
bash install.sh
```

The launcher checks hardware sizing, validates `server/.env`, builds all images, starts services, runs migrations, and seeds the database. Use `make help` to see all targets.

### Prerequisites

| Requirement | Minimum | Recommended |
|---|---|---|
| RAM | 8 GB | 16 GB |
| CPU cores | 4 | 8+ |
| Free disk | 20 GB | 40 GB |
| Docker Desktop RAM | 6 GB | 12 GB |

### Required env vars (`server/.env`)

```env
JWT_SECRET=<openssl rand -hex 32>
JWT_REFRESH_SECRET=<openssl rand -hex 32>
LENS_SECRET_VAULT_KEY=<openssl rand -hex 32>
SOVEREIGN_ADMIN_PASSWORD_KEY=<written to .env by scripts/create-admin-password.mjs>
SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED=<written to .env by scripts/create-admin-password.mjs>
LENS_MAX_TENANTS=1
LENS_ENABLED_TOOLSETS=code_executor,internet_access,pdf_renderer
LIXEDIN_API_URL=http://lixedin_api:4001
LIXEDIN_UI_URL=http://localhost:4002
LIXEDIN_TENANT_DID=did:lens:sovereign:tenant
LIXEDIN_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
MSG91_API_KEY=<MSG91 auth key>
MSG91_EMAIL_FROM=noreply@yourdomain.com
MSG91_EMAIL_TEMPLATE_ID=<optional email OTP template ID>
```

`LIXEDIN_SSO_SECRET` and `LIXEDIN_SYNC_SECRET` live in the root `.env`, which Docker Compose reads. `install.sh` and `make dev-up` generate them. If you call `docker compose` directly, or are upgrading an existing server, first run `bash scripts/ensure-lixedin-secrets.sh`.

Create the encrypted Sovereign Admin password with `node scripts/create-admin-password.mjs`. It writes both values to the root `.env`, which the API container reads.

LLM access is provider-neutral. Configure enabled providers in the LENS Hub using `AgentProviderConfig` records and tenant vault secrets. Supported provider keys are `anthropic`, `openai`, `openrouter`, `huggingface`, `groq`, `together`, `ollama`, and `google-ai`; their default models and base URLs live in `server/src/agents/constants.ts`.

Community Edition includes one tenant and ten active people in it. The people created by the seed count towards the ten. Built-in agents do not.

### Seed credentials

| Role | Email | Password |
|---|---|---|
| Sovereign Admin | `sovereign@lens.com` | Password encrypted into `SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED` |
| Tenant Admin | `admin@lens.com` | Generated, printed once by the seed |
| Doer | `doer@lens.com` | Generated, printed once by the seed |
| Reviewer | `reviewer@lens.com` | Generated, printed once by the seed |
| Client | `client@lens.com` | Generated, printed once by the seed |

The seed generates a random password for each new user and prints it once, so save the output. Existing users keep their password. The same applies to the Lixedin admin unless `ADMIN_PASSWORD` is set.

### Service URLs

- **Frontend** — http://localhost:5173
- **API** — http://localhost:3000
- **API health** — http://localhost:3000/health
- **Lixedin UI** — http://localhost:4002
- **Lixedin API** — http://localhost:4001
- **Lixedin API health** — http://localhost:4001/health

---

## Quick Start — GCP Compute Engine

```bash
bash install-gcp.sh
```

Provisions a VM (default `e2-standard-4`, 80 GB SSD, Ubuntu 22.04, `asia-south1-a`), opens firewall rules, installs Docker on the VM, deploys the full stack including mandatory Hyperledger Fabric DLT, migrates, and seeds. Reads secrets from your local `server/.env` (or prompts for them). To remove the VM:

```bash
bash install-gcp.sh --teardown
```

### Production DB maintenance

Use the checked-in maintenance script for prod flush, seed, and verification instead of ad-hoc SSH commands:

```bash
bash scripts/prod-db-maintenance.sh verify
bash scripts/prod-db-maintenance.sh seed
bash scripts/prod-db-maintenance.sh flush-and-seed --confirm-prod-flush
```

Set your project first with `export GCP_PROJECT=<your-project-id>`, or pass `--project`. The VM and zone default to the GCP launcher values (`vm=lens-vm`, `zone=asia-south1-a`). Destructive flush modes preserve Prisma migration history, truncate LENS and Lixedin application tables, clear `~/lens/shared`, restart services, and optionally seed/synchronize Lixedin.

---

## Make Targets

```
make install           # full local build + start + seed
make install-gcp       # GCP VM provisioning + deploy
make seed              # re-seed LixedIn + LENS in running local containers
make reset             # wipe LixedIn + LENS DBs + reseed (5s abort window)
make flush             # truncate LENS + Lixedin DB data without seeding
make dev-up            # docker compose up -d
make dev-down          # docker compose down
make fabric-up         # start with Fabric DLT profile
make fabric-down       # tear down Fabric test-network + prune chaincode images
```

---

## Agent Capabilities, MCP, and Skills

### MCP Bridge

```bash
# stdio transport (Claude Code / Cline)
claude mcp add lens -- node /path/to/LENS/server/scripts/lens-mcp-server.cjs
```

Set one of these before running:

```bash
export LENS_JWT=<access-token>
# or
export LENS_EMAIL=admin@lens.com
export LENS_PASSWORD=<password printed by the seed>
export LENS_BASE_URL=http://localhost:3000
```

### Included Skills (selected)

| Skill | Purpose |
|---|---|
| `db-workspace` | Create/import/query tenant-scoped PostgreSQL tables (`tenant_{orgId}` schema) via Python/psycopg2 |
| `gmail-campaign` | Merge HTML templates + send personalised emails via Gmail MCP; supports DB recipient lists |
| `doer` / `reviewer` | Role identity skills — system prompt and lifecycle instructions for each agent lane |
| `google-workspace` | Process Google Doc/Sheet/Slides exports |
| `data-operations` | CSV/flat-file validation and data quality |

Skills live at `server/src/skills/{name}/SKILL.md` and are mounted into the running container at `/app/dist/skills/`.

### AGI / ASI Skill Pool

- **Built-in agents** (`agent-doer@…`, `agent-reviewer@…`) are **AGI** — they see and can execute all org skills
- **Custom `AgentPersona` records** are **ASI** — admin assigns an `allowedSkills` list in **Admin → Personas → AI Persona → New Persona**; the agent can discover all skills but the loop halts immediately after `skill_view` on a skill outside the pool, with a checkpoint saved for resume

### Capability Runtime

- `taskCapabilityRegistry` is the schema source for agent tool capabilities
- Handler modules live in `server/src/agents/capabilities/handlers/` and self-register with `registerCapability(...)`
- `discoverCapabilityHandlers()` loads handler files dynamically; `LensCapabilityExecutorService` remains a pure dispatcher with schema coercion, requirement checks, runtime probes, MCP routing, and output ceilings
- Provider adapters normalize Anthropic and OpenAI-compatible tool-call formats before `ToolCallLoopRunner` persists turns, applies governance, executes tools, and resumes multi-turn loops

---

## Workflow Cursor Rules

| Mode | Stored value | Cursor behaviour |
|---|---|---|
| Manual | `DEFAULT` | No auto-dispatch; human delegates to agent for each step |
| Supervised | `SUPERVISED` | Step left READY; user triggers agent via Agent Chat; high-risk/mutating capabilities require human checkpoint |
| Autonomous | `AUTONOMOUS` | Cursor auto-dispatches each READY `AI_AGENT` step without human action (SLA tasks with scheduled run windows) |

Reviewer steps are only spawned when the sequence contains an explicit `REVIEWER`-role step. Setting `reviewerId` on a task does not auto-spawn a reviewer agent — the reviewer acts manually unless a reviewer step is in the sequence. When all sequence steps reach terminal status, the `TaskRun` completes and prompts the Doer for final actuals before task closeout.

---

## Data Persistence

- Docker volumes: `postgres_data`, `redis_data`
- Skills: volume-mounted from `./server/src/skills` → `/app/dist/skills` (edits take effect immediately)
- Tenant data: `server/data/` (Kuzu graph, workspace files)
- Lixedin data: `lixedin_pgdata` Docker volume plus standalone Prisma migrations in `lixedin/server/prisma/migrations`

To fully reset the database:

```bash
bash install.sh --reset
```

---

## Security

- JWT authentication with refresh token rotation
- Bcrypt password hashing
- Multi-tenant data isolation (org-scoped Prisma queries)
- LENS Secret Vault for provider and auxiliary credentials
- Provider-neutral capability governance before every tool execution
- Task-scoped audit events, GASTI anchoring, and workflow cursor dispatch receipts
- Maker-checker: maker and checker must be distinct actors; human override always available
- ASI skill pool enforcement in tool-call loop (not in capability handler)
- Admin stale suppression without record deletion

---

## Testing

```bash
# Backend
cd server && npm test && npm run build

# Frontend
cd client && npm run build
```

---

## Deployment

See `install-gcp.sh` for the full GCP Compute Engine deployment flow. The script handles VM creation, firewall rules, Docker install, mandatory Fabric DLT bootstrap, docker compose build/up, migrations, and seeding in one command.

For custom deployments, ensure:
- `server/.env` is populated with all required secrets
- `ENABLE_LEDGER_MOCK=false docker compose --profile dlt build && ENABLE_LEDGER_MOCK=false docker compose --profile dlt up -d` starts the stack
- `prisma migrate deploy` runs migrations inside `lens_api`
- `SOVEREIGN_ADMIN_PASSWORD_KEY` and `SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED` are set before running `prisma/seed.ts`

---

## Project Structure

```
LENS/
├── client/                 # React + Vite frontend
│   └── src/
│       ├── components/     # Reusable components (TaskModal, PersonaHub)
│       ├── pages/          # Page components (AdminPage, SkillsPage, AgentCommandCenter)
│       ├── hooks/          # Custom hooks
│       ├── store/          # Zustand stores
│       └── lib/            # Utilities
├── server/                 # Node.js + Express backend
│   ├── prisma/             # Schema + migrations + seed.ts
│   └── src/
│       ├── agents/         # Providers, capabilities, governance, cognition, self-evolution
│       ├── skills/         # 150+ system skills (SKILL.md files)
│       ├── services/       # Business logic, task cursor, orchestration, agent loop
│       ├── routes/         # API routes
│       └── controllers/    # Request handlers
├── lixedin/                # Public Exchange service family
│   ├── server/             # Express + Prisma public PIO API
│   ├── ui/                 # React public/owner Lixedin UI
│   └── mcp/                # stdio MCP server for Exchange publishing/search tools
├── install.sh              # Local Docker launcher (build + start + seed)
├── install-gcp.sh          # GCP Compute Engine launcher
├── Makefile                # make install / install-gcp / seed / reset / dev-up / dev-down
└── docker-compose.yml      # Core services + Fabric DLT profile + Lixedin Exchange services
```

---

## Documentation

| File | Contents |
|---|---|
| `docs/GETTING_STARTED.md` | Full local + GCP setup guide |
| `docs/TECHNICAL_SPEC.md` | Architecture, API surface, agent control plane |
| `docs/FUNCTIONAL_SPEC.md` | Product behaviour and module requirements |
| `AGENTS.md` | Code instructions for LLM agents working on this codebase |
| `docs/SECURE_DESIGN.md` | Security model and hardening notes |
| `docs/LENS_MASTER_AGENTIC_TRACKER.md` | Phase/status tracker and audit ledger |

> All reference docs now live under `docs/`. Only `README.md`, `CLAUDE.md`, and `AGENTS.md` remain at the repo root.
