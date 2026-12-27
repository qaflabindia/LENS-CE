# Risk Module — Adaptation into the LENS Workflow

**Companion to:** `docs/risk-module-design-review.md` (the review argued *what* to keep from the Keystone v0.1 design; this document specifies *how* it becomes part of the LENS workflow).
**Pattern of record:** `docs/ear-module-plan.md` — one-way module isolation, additive migrations, by-value task joins, rail-consuming alerts.

---

## 1. The adaptation principle

**The risk module is a system of record; LENS is the execution fabric. The module never runs its own work loop.**

Every unit of work the risk domain generates — refresh this evidence, remediate this finding, fulfil this auditor request, confirm this mapping, review this risk — is dispatched as a **LENS `Task`** and completed through the existing DOER→REVIEWER lifecycle. The module holds domain state (controls, evidence, findings, risks) and *derives* its statuses from task and evidence events; it never re-implements assignment, queues, reminders, rework, or verification.

Boundary rule (same shape as EAR's, add to CLAUDE.md when built):
*The risk module (`server/src/risk/`, `Grc`-prefixed Prisma models) imports LENS public services; LENS never imports the risk module. Additive migrations only; zero columns on existing tables. Feature flag `org.settings.risk.enabled`.*

The linking mechanism is the proven `EarDispatch` trick — a module-owned join, `taskId` held by value, no relation added to `Task`:

```prisma
model GrcDispatch {
  id          String   @id @default(uuid())
  orgId       String
  taskId      String            // FK-by-value to LENS Task; NO relation on Task
  subjectType GrcDispatchSubject // EVIDENCE_REFRESH | REMEDIATION | PBC_REQUEST | MAPPING_REVIEW | RISK_REVIEW
  subjectId   String            // the module entity the task serves
  createdAt   DateTime @default(now())
  @@index([orgId]); @@index([taskId]); @@index([subjectType, subjectId])
  @@map("grc_dispatches")
}
```

No new `TaskType` enum value, no `Task` column — the dispatch table is how the module recognizes its own tasks, exactly as EAR does. This preserves the "zero schema impact on existing tables" guarantee and its CI enforcer.

---

## 2. Workflow mapping — Keystone loop → LENS machinery

The Keystone design's five work loops map onto existing LENS mechanics with almost no invention:

| Risk-module loop | LENS mechanism | What the module contributes |
|---|---|---|
| **Evidence freshness** (T-30/T-7 reminders, expiry) | BullMQ freshness-scan job (workers already exist) → creates a Task for the evidence owner with `dueDate` = expiry; `TaskHeartbeatPreference` + notification rails deliver the reminders | The scan query and the `GrcEvidence` state machine (`fresh → expiring → expired`). Reminder plumbing: **zero new code.** |
| **Finding → corrective action → remediation** | Each remediation item = a Task with `assignedTo` = owner, `reviewerId` = the corrective action's verifier. Closure check runs on task-completion events. | The closure invariant only: *finding closes when every dispatched task is `COMPLETED` and the verifier approved*. **Verifier ≠ owner is not new code** — it is LENS's standing `reviewerId ≠ assignedTo` maker-checker, already enforced and already ledger-anchored on high-risk paths. |
| **PBC / audit request** (`open → submitted → changes_requested → accepted`) | This *is* the Task queue lifecycle: `ASSIGNEE_QUEUE → IN_REVIEW → REWORK → COMPLETED`, with the **auditor-guest as Reviewer** on the dispatched task. `submit_task` = submission, `approve_task` = accepted, `request_rework` = changes requested — capabilities that already exist. | A thin projection: audit-request state is *read from* the task's `queueState`, never stored twice (this satisfies the PRD's "numbers reconcile exactly" bar by construction — one source of truth). |
| **Framework activation → mapping review** (propose-and-confirm) | Suggested mappings land as a review Task for the compliance lead; confirming writes `GrcControlRequirementMap` rows. | The pack importer (BullMQ job) and the suggestion diff. Decision inherited from the review: propose-and-confirm, not auto-create — because in LENS, "propose-and-confirm" is simply a task in someone's queue. |
| **Risk register cadence** (periodic reassessment, treatment tracking) | `ScheduleRequest` (recurring) spawns the review Task; treatment plans dispatch remediation tasks identical to findings' | The `GrcRisk` entity with inherent/residual scores; residual recomputes on control-status events (§3). |

The one loop with **no existing LENS mechanism** is the external-auditor seat itself: LENS has no guest role scoped to an engagement. That is the single genuine workflow extension — an `AUDITOR_GUEST` role whose visibility is bounded by an engagement record, resolving the PRD's blocking open question as **one account per engagement** (the only model that stays inside LENS's org-scoped tenancy without cross-tenant identity plumbing).

## 3. Derived state — recompute on events, one direction

`GrcControl.status` and `GrcRisk.residualScore` are caches derived from workflow events. The module subscribes one-way to what LENS already emits (the same seam EAR uses — `orchestrator.emit('session:ended', …)` plus task-transition events), and recomputes:

```
evidence uploaded / expired          → recompute control.status
dispatched task COMPLETED (approve)  → advance finding / submission / mapping state → recompute control.status
finding opened / closed              → recompute control.status
control.status changed               → recompute framework coverage + risk residual scores
```

Precedence table (fixes review finding §5.2), evaluated top-down, first match wins:

1. any open finding of severity ≥ High on the control → `failing`
2. no implementation recorded → `not_implemented`
3. any required evidence `expired`, or no evidence at all → `needs_evidence`
4. otherwise → `operating`

Coverage math (fixes §5.1): coverage = count of requirements with ≥1 **full** mapping to a non-failing control; partial mappings surface as a separate "partially covered" count. No fractional index in v1 — every dashboard number reconciles against a discrete list.

## 4. Agents in the loop — capabilities, skills, personas

Because risk work arrives as ordinary LENS tasks, **agent personas can already claim and execute it** through the existing tool loop. The module adds only the domain verbs, registered the standard way (`taskCapabilityRegistry`, handlers under `server/src/agents/capabilities/handlers/`, names in `CAPABILITY_NAMES` — never string literals):

| Capability | Purpose | Risk class |
|---|---|---|
| `grc_query_posture` | read controls/coverage/freshness/findings for the org | read-only |
| `grc_attach_evidence` | register an artifact against a control (pairs with existing `submit_visual_evidence`; ledger anchor recorded as provenance) | mutating |
| `grc_propose_mapping` | suggest control↔requirement mappings during activation | mutating, propose-only |
| `grc_update_finding` | progress remediation state on a finding | mutating |
| `grc_close_finding`, `grc_accept_risk` | terminal governance actions | **`requiresHumanCheckpoint` — always** |

Two hard rules carried over from LENS's own governance posture:

- **Agents collect and propose; humans verify and accept.** Closing a finding and accepting a risk are checkpoint-gated regardless of authority mode; risk acceptance above the org's appetite threshold routes to the **Audit Queue** — the same waiver path EAR uses for approval-gated policy violations.
- **Agent-collected evidence is the LENS differentiator** (review §5.6): a persona fulfilling an evidence task attaches the artifact *plus* its Fabric anchor (`AgenticLedgerService` tx) as provenance. This is Keystone's "Phase 2 connectors" vision delivered through machinery LENS already ships — the agent run *is* the connector.

Authoring surface: a `grc-evidence-collection` SKILL.md (and later `grc-gap-assessment`) under `server/src/skills/`, bodies referencing only `CAPABILITY_NAMES` tools, so any persona can be equipped for compliance work like any other duty.

## 5. The DLT ledger as the register's integrity spine

**Assessed against the actual implementation** (`server/src/ledger/agentic-ledger.service.ts`, `server/src/ledger/chaincode/agentic_ledger.go`): the agentic ledger **cannot be the risk register's database, and extends cleanly as its attestation layer.** Both halves of that sentence are load-bearing.

### 5a. Division of labour (hard rule)

| Layer | Holds | Why |
|---|---|---|
| Postgres (`Grc*` models) | current state: scores, treatment status, ownership, prose | mutable, org-scoped queries, joins to controls/evidence/tasks — everything the chaincode deliberately lacks (append-only `PutState`, reject-on-existing-id, `QueryByTask` as the only selector) |
| Fabric (existing chaincode, unchanged) | **hashes and transitions only** — never risk prose | receipts already carry `policyHash`/`datasetHash`, not payloads; business-sensitive risk text must not replicate to peers |

Anchoring is additionally constrained by the service's failure mode: `recordStateTransition` is best-effort (catch → `return null`). That is correct for an anchor and disqualifying for a source of truth — hence the split, and hence §5d.

### 5b. Event catalogue (zero chaincode change)

`LedgerEventType` is an open union built to be extended; `eventType` is a plain string in the Go receipt. The module adds, service-side only:

```
RISK_ASSESSED          // assessment recorded (inherent + residual + method version)
RISK_ACCEPTED          // acceptance sign-off — anchor-required, maker-checker (§5d)
RISK_TREATMENT_CLOSED  // treatment plan verified complete
FINDING_CLOSED         // CAPA closure after verifier approval — anchor-required
EVIDENCE_ATTACHED      // artifact registered; datasetHash = artifact sha256
MAPPING_CONFIRMED      // human confirmed a control↔requirement mapping
```

Deliberately *not* anchored: `control.status` recomputes and coverage math — derived caches, high-frequency, reproducible from anchored inputs. Anchor causes, not consequences.

### 5c. Receipt field mapping (the existing schema already fits)

| `AgentTrustReceipt` field | Risk-module meaning |
|---|---|
| `previousState → newState` | risk/finding lifecycle transition (e.g. `UNDER_TREATMENT → ACCEPTED`) |
| `makerAgent / checkerAgent` | assessor / approver — **risk acceptance gets maker-checker attestation on-chain for free**, the exact control an auditor asks for |
| `riskLevel` | scored band; same `LOW\|MEDIUM\|HIGH\|CRITICAL` scale already used platform-wide |
| `policyHash` / `policyVersion` | hash + version of the org's risk-appetite statement the decision was judged against |
| `datasetHash` | sha256 of the canonical assessment JSON (or evidence artifact) — what makes the register row tamper-evident |
| `parentHash` | previous receipt for the same subject → per-entity hash chain |
| `taskId` | **key convention:** the dispatch task's id when the transition rides a task; otherwise `grc:<entity>:<id>` (e.g. `grc:risk:R-014`), so the existing `QueryByTask` doubles as "fetch this entity's chain" with zero chaincode change |
| `actor` | `HUMAN_PROXY` for sign-offs; `AI_AGENT` for agent-collected evidence |

A `QueryBySubject(subjectType, subjectId)` chaincode function is the eventual clean form (precedent: the spawn-tree args were already a chaincode upgrade), but it is a P6 nicety — the key convention carries v1.

### 5d. Anchor-required rule (the one behavioural change)

Best-effort anchoring stays the default. **Two events are anchor-required: `RISK_ACCEPTED` and `FINDING_CLOSED`** — the governance-terminal transitions. For these:

- the Postgres transition commits with `anchorState = PENDING` and enqueues a BullMQ anchor job (retry with backoff) rather than calling fire-and-forget;
- the job writes `dltTxId` and flips `anchorState = ANCHORED` on success;
- the UI shows the acceptance/closure as **Ledger-verified** only once anchored; a `PENDING` badge is honest state, never hidden;
- a receipt that cannot land after the retry budget surfaces to the admin via the notification rails — a silent `null` is not acceptable for these two events.

This requires **no change to the chaincode and no change to existing callers** — it is a thin `anchorRequired()` wrapper around the existing `recordStateTransition`, owned by the module.

### 5e. Register schema (append-only history + anchor, `EarReasoningEntry` pattern)

```prisma
model GrcRisk {
  id             String   @id @default(uuid())
  orgId          String
  title          String
  description    String
  category       String
  ownerId        String
  status         GrcRiskStatus  // IDENTIFIED | ASSESSED | UNDER_TREATMENT | ACCEPTED | CLOSED
  inherentScore  Int            // likelihood × impact at assessment
  residualScore  Int            // derived cache — recomputed on control-status events (§3)
  appetiteBreach Boolean @default(false)  // residual > org threshold → acceptance routes to Audit Queue
  controls       GrcRiskControlLink[]     // mitigation links into the control library
  assessments    GrcRiskAssessment[]
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  @@index([orgId, status]); @@map("grc_risks")
}

model GrcRiskAssessment {              // append-only; the auditable history the ledger attests
  id            String   @id @default(uuid())
  orgId         String
  riskId        String
  likelihood    Int
  impact        Int
  inherentScore Int
  residualScore Int
  methodVersion String                 // scoring methodology version — assessments are comparable only within a method
  rationale     String
  assessorId    String
  payloadHash   String                 // sha256 of canonical assessment JSON = receipt datasetHash
  eventType     String                 // RISK_ASSESSED | RISK_ACCEPTED | RISK_TREATMENT_CLOSED
  anchorState   GrcAnchorState @default(PENDING)  // PENDING | ANCHORED | FAILED (best-effort events start ANCHORED-optional)
  dltTxId       String?                // Fabric tx once landed
  risk          GrcRisk @relation(fields: [riskId], references: [id])
  createdAt     DateTime @default(now())
  @@index([orgId, riskId]); @@map("grc_risk_assessments")
}
```

The net result: a **regulator-verifiable, hash-anchored risk register history** — every acceptance carries who assessed, who approved, against which appetite-policy version, with a chained receipt on Fabric. Strictly stronger than the Keystone doc's S3-object-lock story, and this replaces its "hash-chaining is a later hardening step" — LENS starts there.

## 6. Trail, notifications, UI

**Trail.** Every module state change writes `AuditLog` (Merkle leaf → `AuditAnchor` → Fabric) via the existing services; the §5 receipts are the *governance* attestations layered on top of that baseline trail. No module-private activity log — one trail, one integrity grade (review §4). PRD R10's CSV export reads from `AuditLog` filtered by the module's entity types.

**Notifications.** Same zero-migration adapter pattern as EAR §10: severity table → existing rails; human-action alerts reuse `REVIEW_REQUESTED` with `[GRC_*]` marker prefixes (evidence expiring T-7 → owner inbox; expired → owner + admin push; finding overdue → verifier + admin; auditor requested changes → assignee push; risk above appetite → Audit Queue; **anchor retry budget exhausted → admin, critical**). No `NotificationType` enum change.

**UI.** A feature-flagged section in the existing client (React/Vite/Tailwind), reusing the prototype's IA — Overview / Frameworks / Controls / Evidence / Findings / Risk register / Engagement room — rebuilt in the LENS design language (`glass-card`, `text-primary`, `rounded-xl`, dark `#030612`; CLAUDE.md §5 vocabulary). Risk rows carry the anchor badge (**Ledger-verified** / Pending). "My work" needs no new screen: risk tasks appear in the user's existing queue like every other task.

## 7. Build order (dependency-derived, EAR-style) — DELIVERED

All six phases are implemented on `server/src/risk/` behind `org.settings.risk.enabled` (91 module tests).

| Phase | Shipped | Proof |
|---|---|---|
| P0 ✅ | `grc_*` migrations, flag gate, `GrcAttestationService` (GRC event types, `grc:` key convention, two-tier anchoring, BullMQ anchor queue), `RiskModule.initialize()` seam | Flag off = zero effect; receipts land `dltTxId` |
| P1 ✅ | Control library, JSON pack validator/importer + SOC 2 starter pack, mapping review dispatch, discrete coverage math, `MAPPING_CONFIRMED` attested | Activate pack → confirm → live gap assessment |
| P2 ✅ | Freshness lifecycle (T-30), 6-hour scan, refresh-task dispatch (deduped via `GrcDispatch`), control-status precedence, `grc_attach_evidence` capability, `EVIDENCE_ATTACHED` anchored | Expiring evidence becomes an assigned, reminded task with anchored provenance |
| P3 ✅ | Findings/CAPA, pure closure invariant, verifier-as-task-reviewer, `session:ended` seam (`[GRC_FINDING_READY]` marker), anchor-required `FINDING_CLOSED` | Verified closure, ledger-anchored, maker-checker on-chain |
| P4 ✅ | 5×5 scoring (method v1.0.0), residual recompute on control events, appetite threshold + waiver, append-only assessments, anchor-required `RISK_ACCEPTED`, review-cadence sweep | Residual moves when control status moves |
| P5 ✅ | Engagements, auditor binding (one account per engagement, auto-expiring), PBC-as-task projection, auditor anchor-verification view, external-role scoping | External audit in-platform against the verifiable register |
| P6 ✅ | `grc_query_posture` capability, `grc-evidence-collection` + `grc-gap-assessment` skills, runtime-signal auto-evidence sweep, receipt-chain endpoint (`GET /api/grc/ledger/:entity/:id`) | Agents keep the posture fresh |

### 7a. Recorded deviations from this plan (implementation decisions)

1. **Packs are JSON**, not YAML — the server has no YAML dependency; the schema is isomorphic.
2. **Coverage eligibility** excludes `NOT_IMPLEMENTED` controls as well as `FAILING` — a confirmed mapping to an unbuilt control is not readiness.
3. **Risk acceptance** is a guarded two-party action (approver ≠ owner, mandatory waiver justification above appetite) rather than a dispatched Audit-Queue waiver task; the receipt still carries maker/checker. The task-based waiver route can layer on without schema changes.
4. **Auditor-guest is an engagement binding** (`auditorUserId` + `accessExpiresAt` on a CLIENT-role user), not a `UserRole` enum value — preserves the zero-migration guarantee; resolves the PRD open question as one account per engagement.
5. **`QueryBySubject` chaincode upgrade skipped** — the `grc:` key convention over the existing `QueryByTask` carries the receipt-chain query; no chaincode change shipped.
6. **Runtime-signal auto-evidence** ships two signals (`lens-audit-anchoring`, `lens-execution-policies`), opt-in via control `templateKey`; more signals are additions to one registry map.

### 7b. Known remaining work

- ~~Anchor-retry exhaustion admin alert~~ — **closed**: exhausted anchor budgets now notify every Hub Admin via `REVIEW_REQUESTED` with the `[GRC_ANCHOR_FAILED]` marker.
- ~~`dist` asset gap~~ — **closed**: `npm run build` copies `src/skills`, `src/prompts`, and `src/risk/packs` to `dist` (`scripts/copy-static-assets.mjs`).
- ~~Evidence object store~~ — **closed**: `GrcEvidenceStorageService` (`server/src/risk/grc-evidence-storage.ts`), dual-mode exactly like the ledger's `ENABLE_LEDGER_MOCK` shape. GCS (not S3 — the platform's actual deployment target is GCP, per `install-gcp.sh`) when `GRC_EVIDENCE_BUCKET` is set; local-disk fallback otherwise, mirroring the existing `ensureTenantSharedPaths` tenant-prefix pattern. Keys are content-addressable (`orgs/<orgId>/evidence/sha256/<hash>`) — the key *is* the artifact hash, so tamper-evidence comes from the key scheme plus the ledger anchor, not from a storage-provider WORM lock. That resolves the original design review's caution about compliance-mode Object Lock being irrevocable: governance-mode retention is sufficient here. GCS-mode signed-URL upload/download is implemented per the SDK's documented API but **unverified against live GCP** (no credentials in this build environment) — local-disk mode is fully verified end-to-end (upload → hash-verify → attach → control recompute → download, and cross-org key non-collision) against a live Postgres in `src/risk/__integration__/`.

---

## 8. What is explicitly *not* built

- No module-owned task system, reminder engine, or notification engine — dispatch + rails only.
- No parallel activity log or hash chain — `AuditLog`/Fabric is the trail.
- **No risk data on-chain** — receipts carry hashes and transitions only; prose stays in Postgres (§5a).
- **No chaincode changes in v1** — event types and the `grc:` key convention ride the existing `RecordStateTransition`/`QueryByTask` surface; `QueryBySubject` is a P6 option.
- No RLS assumption — app-layer `orgId` scoping like the rest of LENS until RLS lands platform-wide (platform decision, tracked in the review §4).
- No auto-created controls on activation — propose-and-confirm through the task queue.
- No fractional coverage index in v1 — discrete, reconcilable counts only.
- No changes to existing models, enums, or the agent loop — additive everything, enforced by the same CI schema-diff guarantee EAR uses.
