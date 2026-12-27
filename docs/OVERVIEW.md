# LENS — Platform Overview

**Gigkri Technology Private Limited · Chennai – 600056, Tamil Nadu, India**
**Repository:** `github.com/qaflabindia/LENS-CE` (public)
**Terms jurisdiction:** Indian Contract Act, 1872 · Chennai courts

---

## What is LENS?

LENS is a sovereign, multi-tenant **Agentic Command Centre** for human-AI collaborative work.  
It gives organisations a single governed environment where human teams and autonomous AI agents plan, execute, review, and audit work together — under maker-checker governance and a full DLT audit trail.

LENS is not a chatbot wrapper. It is an institutional-grade operating system for mixed human-agent teams.

---

## Vocabulary

| LENS term | Meaning |
|---|---|
| **Hub** | An organisation's workspace — the top-level tenant unit |
| **Cluster** | A team within a Hub |
| **Mission** | A high-level goal assigned to a Cluster |
| **Persona** | An AI agent registered within a Hub |
| **Receiver** | A client / stakeholder who tracks deliverables |
| **Sovereign Admin** | Platform-level superuser above Hub admins |
| **Deployed** | Published and active (skills, agents) |
| **Audit Queue** | The review queue for flagged outputs |

---

## User Roles

| Role | Capability |
|---|---|
| `SOVEREIGN_ADMIN` | Platform-wide governance, cross-Hub visibility |
| `ADMIN` | Hub admin — manages members, subscriptions, providers, settings |
| `DOER` | Executes missions and delivers task results |
| `REVIEWER` | Audits quality and approves outputs |
| `CLIENT` | Tracks milestones (read-only stakeholder view) |

---

## Core Feature Set

### Task Lifecycle (Maker-Checker)

Every task moves through a strict five-state lifecycle:

```
Pending → In Progress → Pending Review → Completed
                    ↘                 ↗
                      Cancelled
```

The pattern applies symmetrically to all work combinations:

- human maker → human reviewer
- agent maker → human reviewer
- human maker → agent reviewer
- agent maker → agent reviewer *(high-risk paths require ledger-verified quorum)*

### Workflow Cursor

Saved workflow steps become the run plan for a task. LENS advances a cursor automatically:

1. A Doer picks up the task → status moves to `IN_PROGRESS`.
2. Workflow steps are authored (by human or Workflow Assistant).
3. Saving creates / reconciles the executable `TaskRun`.
4. LENS finds the next `READY` step.
5. If the step is assigned to `AI_AGENT` and the authority mode is `AUTONOMOUS`, LENS auto-dispatches it. In `SUPERVISED` / `DEFAULT` modes the human triggers it.
6. Completed / failed / skipped steps are locked; future steps remain editable.

### Agent Authority Modes

| Mode | UI label | Behaviour |
|---|---|---|
| `DEFAULT` | Manual | Human-driven; no auto-dispatch |
| `SUPERVISED` | Supervised | Agent chat; high-risk/mutating capabilities require human checkpoint |
| `AUTONOMOUS` | Autonomous | Unattended; cursor auto-dispatches ready AI steps |

### Skill Pool

- **AGI personas** (built-in provisioned agents) — unrestricted access to the full skill library.
- **ASI personas** (custom `AgentPersona` records) — admin-assigned skill whitelist enforced at runtime. Loop halts on an out-of-pool skill and saves a checkpoint; admin adds the skill; human clicks **Resume from Checkpoint**.

### Realtime Sync

Socket.io push architecture delivers task mutation events (`TASK_CREATED`, `TASK_UPDATED`, `TASK_SUPPRESSED`, and 8+ others) instantly to all involved parties. Calendar, dashboard, task detail, and agent command centre update silently without skeleton flashes. Platform heartbeat and anomaly events fire every 30 seconds.

### Skills Hub

150+ built-in system skills. Notable examples:

- `db-workspace` — PostgreSQL tenant table operations
- `gmail-campaign` — personalised HTML email via Gmail MCP

Agents can curate durable procedural learnings from finished sessions into reusable org skills.

---

## Technology Stack

### Backend

| Layer | Technology |
|---|---|
| Runtime | Node.js 20+ · TypeScript (strict) |
| Framework | Express.js |
| ORM | Prisma |
| Database | PostgreSQL 15 (pgvector extension) |
| Cache / Queue | Redis 7 · BullMQ |
| Auth | JWT (access 15 min · refresh 7 d) · bcryptjs |
| AI — primary | Anthropic Claude (`claude-sonnet-4-6`) |
| AI — compatible | OpenAI, OpenRouter, HuggingFace, Groq, Together, Ollama, Google AI |
| Identity | Veramo DIDs · W3C Verifiable Credentials |
| Trust layer | Hyperledger Fabric v2.5 (GASTI — Governed Autonomous State Transition Infrastructure) |
| Payments | Razorpay (INR, live keys active) |
| Secrets | LENS Secret Vault (AES-GCM, `LENS_SECRET_VAULT_KEY`) |

### Frontend

| Layer | Technology |
|---|---|
| Framework | React 18 · TypeScript · Vite |
| Styling | Tailwind CSS (glassmorphic design system) |
| Animation | Framer Motion |
| State | Zustand |
| Routing | React Router v6 |
| Data fetching | TanStack Query |

### Infrastructure

| Layer | Technology |
|---|---|
| Containerisation | Docker · Docker Compose |
| Cloud | GCP Compute Engine (`lens-vm`, `asia-south1-a`) |
| OS | Ubuntu 22.04 |
| Reverse proxy | Nginx (client container) |
| Blockchain nodes | Hyperledger Fabric — 1 orderer · 2 org peers |
| Companion app | Lixedin Exchange (`lixedin_api :4001` · `lixedin_ui :4002`) |

---

## Architecture Diagram

```
┌───────────────────────────────────────────────────────────────┐
│                         LENS Platform                          │
│                                                               │
│  ┌──────────────┐    ┌──────────────┐    ┌────────────────┐  │
│  │   Client     │    │     API      │    │  PostgreSQL 15 │  │
│  │  React/Vite  │───▶│  Express.js  │───▶│  + pgvector    │  │
│  │   :5173      │    │   :3000      │    │   :5433        │  │
│  └──────────────┘    └──────┬───────┘    └────────────────┘  │
│                             │                                  │
│               ┌─────────────┼──────────────┐                  │
│               ▼             ▼              ▼                   │
│           ┌───────┐    ┌────────┐   ┌────────────────────┐   │
│           │ Redis │    │  MCP   │   │ Hyperledger Fabric  │   │
│           │ :6379 │    │ server │   │ (GASTI trust layer) │   │
│           └───────┘    └────────┘   └────────────────────┘   │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐  │
│  │                  Lixedin Exchange                       │  │
│  │         lixedin_api (:4001)  ·  lixedin_ui (:4002)    │  │
│  └────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────┘
```

---

## Subscription & Licensing

### Free Tier

- **10 human members** per Hub (agent-prefixed users are excluded from the count)
- No expiry · No payment required

### Professional Tier — Volume Pricing

| Users licensed | Rate (USD / user / month) |
|---|---|
| ≤ 50 | $5.00 |
| ≤ 500 | $4.00 |
| ≤ 5,000 | $3.00 |
| ≤ 50,000 | $2.00 |
| > 50,000 | $1.00 |

### Billing Options

| Plan | Amount charged | Access granted |
|---|---|---|
| Monthly | 1 month | 1 month |
| Annual | 10 months | 12 months **(2 months free)** |

### Payment

- **Gateway:** Razorpay (Indian payments, INR)
- **Currency conversion:** USD → INR at rate configured via `USD_TO_INR_RATE` env var (default: 83)
- **Security:** Amount and seat quantity are locked in Razorpay `order.notes` at order creation. HMAC-SHA256 signature verified before fulfilment. Client cannot tamper with price or quantity post-order.
- **All fees are non-refundable** per Terms of Service.

### License Key

- Format: `LENS-XXXXXX-XXXXXX-XXXXXX-XXXXXX`
- Generated once on first PRO activation (`crypto.randomBytes`)
- Persisted on the `Subscription` record and reused across renewals
- Displayed in the Hub admin Subscription panel with a one-click copy button

### Cancel Policy

- Cancellation sets `status = CANCELLED` but does **not** revoke PRO access immediately.
- PRO access and seat limits remain active until `periodEnd`.
- No pro-rata refund.

---

## Registration Flow

```
User visits /register
     │
     ▼
[Step 0]  Terms of Service
  · Force-scroll to bottom required
  · Checkbox + Accept button
  · TERMS_VERSION = '1.0' captured

     │
     ▼
[Step 1]  Registration form
  · orgId, name, email, password, role
  · termsVersion appended to payload

     │
     ▼
API: POST /auth/register
  · Validate termsVersion === '1.0'
  · Serializable transaction:
      ├─ Check email uniqueness
      ├─ Fetch subscription + count seats
      ├─ Check seat limit (PRO: paidSeats  /  FREE: 10)
      ├─ Create user
      └─ Upsert subscription
           (record termsVersion + termsAcceptedAt)
     │
     ├─ 402 → Seat limit exceeded → UpgradeModal
     └─ 200 → JWT issued → navigate to app
```

---

## Payment Flow

```
Admin → Subscription tab → UpgradeModal
  · Select quantity (users) + billing period
  · Volume tier auto-selected; total shown in USD + INR

     │
     ▼
POST /subscriptions/create-order
  · Server computes amount via computeOrder(qty, billingPeriod)
  · Creates Razorpay order
      notes: { orgId, qty, billingPeriod, months, usdCents }
  · Returns: { razorpayOrderId, amount, currency, keyId, computation }

     │
     ▼
Razorpay checkout.js (browser)
  · Card / UPI / NetBanking

     │
     ▼
POST /subscriptions/verify-payment
  · HMAC-SHA256 verify (orderId|paymentId)
  · Fetch order from Razorpay → read notes (authoritative)
  · Assert order.notes.orgId === caller's orgId
  · Generate license key (first activation only)
  · Update Subscription:
      plan=PRO · paidSeats=qty · licenseKey · periodEnd
  · Create SubscriptionPayment record
  · Return: { plan, quantity, billingPeriod, licenseKey, periodEnd }
```

---

## Key API Routes

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register user (requires `termsVersion`) |
| POST | `/api/auth/login` | Public | Login |
| GET | `/api/subscriptions/status` | Admin | Hub subscription + seat usage |
| GET | `/api/subscriptions/public/price` | Public | Compute price for qty + billing period |
| POST | `/api/subscriptions/create-order` | Admin | Create Razorpay order (authenticated Hub) |
| POST | `/api/subscriptions/verify-payment` | Admin | Verify + activate subscription |
| POST | `/api/subscriptions/cancel` | Admin | Cancel subscription |
| GET | `/api/subscriptions/payments` | Admin | Payment history |
| POST | `/api/subscriptions/public/create-order` | Public | Registration paywall order |
| POST | `/api/subscriptions/public/verify-payment` | Public | Registration paywall verify |

---

## Security Model

| Threat | Mitigation |
|---|---|
| Seat race (concurrent registration) | Serializable PostgreSQL transaction wraps count-check + user-create |
| Payment amount tampering | Qty / price locked in `order.notes` server-side; fetched from Razorpay after HMAC verify |
| Cross-org payment replay | `order.notes.orgId` asserted against caller's orgId after verify |
| Role abuse | Subscription endpoints restricted to `ADMIN` / `SOVEREIGN_ADMIN` via middleware |
| Stale terms acceptance | `termsVersion` validated server-side at registration; mismatch → 400 |
| Secret leakage | `.env` files gitignored; Razorpay secret shown once in dashboard |
| Agent authority drift | Capability registry enforces skill whitelist at runtime; out-of-pool → halt + checkpoint |
| Irreversible actions | GASTI DLT anchor + AGCC governance layer gate all consequential autonomous steps |

---

## Agentic Runtime

| Component | Location | Role |
|---|---|---|
| `ToolCallLoopRunner` | `server/src/agents/cognition/tool-call-loop.ts` | Background agentic execution engine |
| `LensCapabilityExecutorService` | `server/src/agents/` | Pure dispatcher for tool calls; no logic |
| `taskCapabilityRegistry` | `server/src/agents/capabilities/capability.registry.ts` | Single source of truth for all tool schemas |
| `AgentCapabilityCall` | type contract | Call shape for every capability invocation |
| `CapabilityExecutionContext` | type contract | Execution context passed to each handler |

Provider factory (`createAgentProvider`) selects the right SDK at runtime. SDK imports are allowed only in their designated provider directories.

---

## Database Schema (key tables)

| Table | Purpose |
|---|---|
| `users` | Hub members (humans + agent users) |
| `organizations` | Top-level tenant records |
| `subscriptions` | Plan, status, paidSeats, licenseKey, billingPeriod, periodEnd, termsVersion |
| `subscription_payments` | Payment audit trail (amount, qty, billingPeriod, Razorpay IDs) |
| `tasks` | Task lifecycle records |
| `task_runs` | Executable workflow step sequences |
| `agent_personas` | AI agent identities (capabilities, runtime config, budget) |
| `clusters` | Teams within an org |
| `skills` | Registered system and org-level skills |
| `sessions` | Agent execution sessions with event timeline |

---

## Deployment

### GCP Instance

| Field | Value |
|---|---|
| VM name | `lens-vm` |
| Zone | `asia-south1-a` |
| Project | `<your-project-id>` |
| Repo path on VM | `~/lens/` |
| Git remote | `https://github.com/qaflabindia/LENS-CE.git` |

### Live Container Status

| Container | Port | Status |
|---|---|---|
| `lens_api` | 3000 | healthy |
| `lens_client` | 5173 | healthy |
| `lens_postgres` | 5433 | healthy |
| `lens_redis` | 6379 | healthy |
| `lens_ollama` | 11434 | healthy |
| `lens_mcp` | — | up |
| `lixedin_api` | 4001 | healthy |
| `lixedin_ui` | 4002 | healthy |
| `lixedin_postgres` | 5434 | healthy |
| Hyperledger Fabric (7 nodes) | various | all up |

### Standard Deploy Command

```bash
gcloud compute ssh lens-vm --zone asia-south1-a --project <your-project-id> --command "
  cd ~/lens && git pull origin main &&
  docker compose exec -T api npx prisma migrate deploy &&
  docker compose exec -T client npm run build 2>&1 | tail -3 &&
  docker compose restart api
"
```

---

## Required Environment Variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Access token signing key |
| `JWT_REFRESH_SECRET` | Refresh token signing key |
| `LENS_SECRET_VAULT_KEY` | AES-GCM key for vault secrets |
| `SOVEREIGN_ADMIN_PASSWORD_KEY` | Key used to derive the Sovereign Admin credential |
| `SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED` | Encrypted Sovereign Admin password |
| `ANTHROPIC_API_KEY` | Claude API access |
| `RAZORPAY_KEY_ID` | Razorpay public key (`rzp_live_*` in production) |
| `RAZORPAY_KEY_SECRET` | Razorpay secret — **never commit to git** |
| `USD_TO_INR_RATE` | Pricing conversion rate (default: 83) |
| `VERAMO_SECRET_KEY` | Veramo DID signing key |
| `FABRIC_CONNECTION_PROFILE` | Path to Hyperledger Fabric connection profile |
| `RESEND_API_KEY` | Email delivery (optional) |

---

## Terms of Service Summary

- **Governing law:** Indian Contract Act, 1872
- **Jurisdiction:** Chennai, Tamil Nadu
- **Company:** Gigkri Technology Private Limited, Chennai – 600056
- **Consumer:** Second Party (the Hub registrant)
- **All subscription fees:** non-refundable
- **Current version:** `1.0` (effective 15 June 2026)
- **Acceptance recorded on:** `Subscription.termsVersion` + `Subscription.termsAcceptedAt`

---

*LENS is licensed under [CC BY-NC 4.0](../LICENSE). Commercial use needs separate permission.*
*Gigkri Technology Private Limited, Chennai.*
