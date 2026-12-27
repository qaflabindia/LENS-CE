# EAR Autonomy Module — Implementation Plan

**Status:** Plan of record · **Scope:** additive module, zero regression to current LENS · **Flag:** `org.settings.ear.enabled`
**Backend name:** EAR (as-is, `server/src/ear/`) · **Client name:** Autonomy Centre (Command Centre) · **Reference:** `EAR/` Python package (conceptual only, not a dependency)

---

## 1. Thesis

LENS already ships EAR's **execution substrate** (orchestrator, tool loop, DOER↔REVIEWER rework, SIPOC steps, memory, DLT ledger). EAR adds the **declarative-judgment layer** on top: the model judges (relevance, policy, delegation, goal), code enforces, the trail records. This module is 7 additive Prisma models + 5 judgment services + a markdown loader + an authoring UI — consuming LENS's public services one-way. **LENS never imports EAR.**

Boundary rule (canonical, add to CLAUDE.md): *EAR imports LENS public services; LENS never imports EAR. Additive migrations only. Backend uses EAR stage names under `server/src/ear/` and `Ear`-prefixed Prisma models; UI uses Autonomy Centre labels. The `EAR/` Python package is the conceptual reference, not a runtime dependency.*

---

## 2. Frozen ontology

| Element | Definition (user's words, amended) | Backend | UI label |
|---|---|---|---|
| Intent | The task-step statement. **Fractal**: root intent (the request) + derived intents (each step, scoped to its persona), chained by `parentIntentId` | `EarIntent` | Intent / "Intent Inbox" |
| Task | Each SIPOC statement — input/output, upstream (supplier)/downstream (customer) | `EarTaskDefinition` (+ reuse `TaskSequenceStep.sipoc`) | Task |
| Skill | Generative narrative — what the agent is really capable of | `SKILL.md` (reuse) | Skill |
| Persona | Set of skills listed for delegation of task | `AgentPersona` (reuse) | Persona |
| Workflow | Ordered steps, each mapped to a persona | `TaskSequence` (reuse) | Workflow |
| Process | Stack of workflow sequences — **order and condition of execution** | `EarProcess` | Process |
| Policy | Stack of **Governance / Control / Risk** statements, mapped to a process | `EarPolicy` | Policy |
| Schedule | Recurrence trigger | `ScheduleRequest` / `AgentCronJob` (reuse) | Schedule |
| Runtime | Binds processes + policies + provider + memory strategy; the deployable | `EarRuntime` | Runtime ("Deploy") |
| Goal | Completion statement of the intent — cycle until met or blocker named | GoalKeeper (service) | "Goal Tracking" |
| Reasoning | Every judgment recorded with rationale, anchored | `EarReasoningEntry` | "Reasoning Trail" |

Three deltas vs. canonical EAR, kept as improvements: **execution conditions** on process entries (EAR has none), **GRC-categorized** policies, **fractal intent** (`parentIntentId`).

---

## 3. Gap summary (verified this session)

**Covered — reuse, zero build (11):** SIPOC steps (design+exec, Fabric-anchored — *ahead of EAR*), SKILL.md skills, AgentPersona, TaskSequence workflows, authored step→persona, schedules, orchestrator+tool loop, memory/history, tool+skill discovery, Audit Queue/REVIEWER, tenant+ledger+DID.

**Partial (5):** derived intent exists via `delegate_steps` lineage but no entity; step→persona unjudged when null; order mechanical (no conditions, no judged ordering); policies are sandbox-containment (`ExecutionPolicyProfile`) not judged prose; goal = counts not judgment.

**Missing — net-new (build targets):** `EarProcess` (keystone), `EarPolicy`+Governor, policy→process join, `EarIntent`+Inbox, Discoverer/Selector, GoalKeeper, `EarReasoningEntry` trail, `EarRuntime`, authoring UI.

---

## 4. Isolation architecture

**One-way, four consume-only seams. Only one line added outside `server/src/ear/`.**

| Seam | Mechanism | Existing code touched |
|---|---|---|
| Dispatch | adapter calls `TaskService` / `orchestrator.spawnSubagent(taskId, role, opts)` (already public) | none |
| Events | subscribe to `orchestrator.emit('session:ended', {taskId, sessionKey, status})` — same as `AgentLoopService.initialize()` | one line: `EarModule.initialize(orchestrator)` in server bootstrap |
| Catalog reads | Personas/skills/sequences/SIPOC via existing services + Prisma | none |
| Recording | `AgenticLedgerService.recordStateTransition(...)` anchors `EarReasoningEntry`; memory extraction fires regardless of spawner | none |

**The non-collision trick.** `isDeadProcess` kills the existing auto-loop for any task where `agentAuthorityMode !== 'AUTONOMOUS'` ("only the human drives execution"). EAR **dispatches its tasks in non-AUTONOMOUS mode** → the existing agent-loop sees them, checks authority mode, stands down by its own unmodified rules. EAR's GoalKeeper (same `session:ended` event) drives only tasks in its own `EarDispatch` registry (`earIntentId ↔ taskId`), ignores all others. No double-spawn, no flag checks bolted into existing code, no shared mutable state. `Task` gains **zero columns** — `EarDispatch` is EAR's own join table.

**Consequences (accepted):** (1) EAR runs don't inherit the existing loop's transient-retry — GoalKeeper owns judged retry-on-FAILED. (2) EAR must spawn its own REVIEWER when a sequence has a reviewer step (existing auto-advance also stands down under the authority rule). (3) Existing AUTONOMOUS tasks get none of the new judgment until explicitly opted in later. All three are the deliberate price of "don't disturb LENS."

---

## 5. Schema (additive migration `ear_module`)

All models `@@map`ed snake_case, all carry `orgId` + `@@index([orgId])`. Enums prefixed `Ear`.

```prisma
model EarRuntime {                      // the deployable binding
  id            String   @id @default(uuid())
  orgId         String
  name          String
  status        EarRuntimeStatus @default(DRAFT)   // DRAFT | DEPLOYED | PAUSED | ARCHIVED
  providerKey   String?                            // null → org default provider
  model         String?
  memoryStrategy Json?                             // context/recall/spawn strategy (memory.md analog)
  processes     EarProcess[]
  policies      EarPolicy[]                        // runtime-wide scope
  intents       EarIntent[]
  createdById   String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([orgId, status]); @@map("ear_runtimes")
}

model EarProcess {                      // stack of workflows + order/condition; discoverable
  id           String   @id @default(uuid())
  orgId        String
  runtimeId    String
  name         String
  description  String                              // REQUIRED — Discoverer matches intent against this
  entries      Json                                // [{sequenceId, order, condition: "<english>"}] ordered stack
  policies     EarPolicy[]                         // process-scoped (primary attachment)
  status       EarProcessStatus @default(DRAFT)
  runtime      EarRuntime @relation(fields:[runtimeId], references:[id])
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  @@index([orgId, status]); @@map("ear_processes")
}

model EarPolicy {                       // judged GRC statement
  id            String   @id @default(uuid())
  orgId         String
  category      EarPolicyCategory                  // GOVERNANCE | CONTROL | RISK
  statement     String                             // plain-English, LLM-judged
  fallbackExpr  String?                            // safe boolean/arith over intent.context; never eval()
  scope         EarPolicyScope   @default(PROCESS) // RUNTIME | PROCESS | WORKFLOW | TOOLS
  approvalRequired Boolean @default(false)         // gated violation → Audit Queue waiver
  runtimeId     String?                            // when scope=RUNTIME
  processId     String?                            // when scope=PROCESS
  workflowId    String?                            // TaskSequence.id when scope=WORKFLOW
  runtime       EarRuntime? @relation(fields:[runtimeId], references:[id])
  process       EarProcess? @relation(fields:[processId], references:[id])
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([orgId, scope]); @@map("ear_policies")
}

model EarIntent {                       // root or derived (fractal)
  id            String   @id @default(uuid())
  orgId         String
  runtimeId     String?
  parentIntentId String?                           // null → root; set → derived step-intent
  text          String
  context       Json?                              // typed facts for policy judgment
  source        EarIntentSource  @default(MANUAL)  // MANUAL | SCHEDULE | CRON | WEBHOOK | EVENT
  status        EarIntentStatus  @default(RECEIVED)// RECEIVED|DISCOVERING|GOVERNED|DISPATCHED|RUNNING|MET|BLOCKED|REJECTED
  selectedProcessId String?
  runtime       EarRuntime? @relation(fields:[runtimeId], references:[id])
  dispatches    EarDispatch[]
  reasoning     EarReasoningEntry[]
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([orgId, status]); @@index([parentIntentId]); @@map("ear_intents")
}

model EarDispatch {                     // EAR-owned join: intent ↔ LENS task (keeps Task columns untouched)
  id            String   @id @default(uuid())
  orgId         String
  earIntentId   String
  taskId        String                             // FK-by-value to LENS Task; NO relation added to Task
  continuations Int      @default(0)
  reworks       Int      @default(0)
  lastBlocker   String?                            // goal_not_met_yet | needs_user_input | external_wait | missing_evidence | run_failed
  noProgressStreak Int   @default(0)
  intent        EarIntent @relation(fields:[earIntentId], references:[id])
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([orgId]); @@index([taskId]); @@map("ear_dispatches")
}

model EarTaskDefinition {              // reusable SIPOC step catalog (EAR TaskDefinition)
  id           String   @id @default(uuid())
  orgId        String
  name         String
  instruction  String
  sipoc        Json                                // {supplier, inputs, process, outputs, customer}
  artifact     String?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  @@index([orgId]); @@map("ear_task_definitions")
}

model EarReasoningEntry {              // the trail — every judgment + rationale
  id           String   @id @default(uuid())
  orgId        String
  earIntentId  String?
  stage        EarStage                            // GOVERNOR|DISCOVERER|SELECTOR|DELEGATOR|GOAL|AUDITOR
  verdict      String                              // typed per stage (complies/blocked, met/blocker, selected id, ...)
  rationale    String                              // model's stated why
  model        String?
  usage        Json?                               // token/cost snapshot
  dltTxId      String?                             // Fabric anchor from recordStateTransition
  intent       EarIntent? @relation(fields:[earIntentId], references:[id])
  createdAt    DateTime @default(now())
  @@index([orgId, stage]); @@index([earIntentId]); @@map("ear_reasoning_entries")
}
```

Enums: `EarRuntimeStatus`, `EarProcessStatus`, `EarPolicyCategory`, `EarPolicyScope`, `EarIntentSource`, `EarIntentStatus`, `EarStage`. **No changes to existing models/enums.**

---

## 6. Judgment services (`server/src/ear/stages/`)

Shared shape (each = one prompt, one typed verdict, one `EarReasoningEntry`, deterministic fallback when no model — mirrors EAR's offline-usable design):

```
judge(input, context, modelBinding?) → { verdict, rationale }  →  ReasoningLog.record(stage, verdict, rationale)
```

| Service | Input → Output | Fallback (no model) |
|---|---|---|
| `Governor` | (policies[], intent.context) → unresolved violations[] + rationale; approval-gated violation waived only by human Audit-Queue verdict | evaluate `fallbackExpr` safely; no expr → pass-with-flag |
| `Discoverer` | (rootIntent, EarProcess.description[]) → relevant process ids | keyword overlap on name/description |
| `Selector` | (candidates[]) → chosen process, most-relevant first | first candidate |
| `Delegator` | (step.instruction, personas[]) → personaId when step unmapped | leave null → generalist |
| `GoalKeeper` | (intent, session result) → `{met | blocker, next_step}`; only `goal_not_met_yet` continues; no-progress breaker after streak≥2 | ungraded → stop, surface (never fabricate satisfaction) |

`ReasoningLog` (`server/src/ear/trail/`) writes `EarReasoningEntry` then best-effort `AgenticLedgerService.recordStateTransition` for `dltTxId`.

---

## 7. The autonomous cycle

```
EarIntent(RECEIVED)
  → Governor.judge(runtime.policies)         [DISCOVERING blocked? → BLOCKED/Audit Queue]
  → Discoverer → Selector (match EarProcess.description)        → selectedProcessId
  → Governor.judge(process.policies)                            [GOVERNED]
  → adapter: create Task (non-AUTONOMOUS) from process entries; record EarDispatch   [DISPATCHED]
  → orchestrator.dispatch → tool loop → steps/SIPOC/REVIEWER    [RUNNING]
  → on session:ended (EAR-owned tasks only):
       GoalKeeper.judge → MET  → close intent
                        → goal_not_met_yet → spawnSubagent(continuation, next_step), streak/budget check
                        → needs_user_input|external_wait → BLOCKED, surface; resume via APPROVAL_RESOLUTION wakeup
                        → missing_evidence|run_failed → BLOCKED/terminal
```

Delegator runs at composition when a step's `personaId` is null. Scheduler/condition judging (process `entries[].condition`) is an add-on after the trail exists.

---

## 8. Build order (dependency-derived)

**Trail must go first — every other service writes to it; retrofitting rationale into four services later is the exact rework to avoid.**

| Phase | Ships | Depends on | Proves |
|---|---|---|---|
| P0 | migration + `EarModule.initialize` wiring + feature flag + adapters (dispatch/catalog/events) | — | module loads, flag gates, zero effect off |
| P1 | `EarReasoningEntry` + `ReasoningLog` + ledger anchor + `EarAlertService` (§10) subscribed to trail | P0 | trail records + anchors; no phase runs unobserved |
| P2 | `GoalKeeper` on `session:ended` for `EarDispatch` tasks; blocker taxonomy; no-progress breaker; judged retry | P1 | autonomous completion of an EAR-dispatched task; stops vs. spins |
| P3 | `EarPolicy` + `Governor` (runtime + process scope); Audit Queue waiver route | P1 | judged GRC gating pre-dispatch + per-tool |
| P4 | `EarProcess` catalog + markdown loader (`process.md`/`policy.md`/`persona.md`) | P2,P3 | discoverable capability catalog |
| P5 | `EarIntent` Inbox (§9f) + `Discoverer`/`Selector` + source adapters (cron bare-prompt first) | P4 | intent → self-selected work (removes human from entry) |
| P6 | `Delegator` + condition/order judging; `EarRuntime` Deploy gate (§9g) + Freeform editors (§9a–9e); Reasoning Trail viewer | P4 | full pipeline + authoring |

v1 = P0–P3 (autonomous completion of authored work, governed, recorded). v2 = P4–P6 (self-tasking). Ship nothing in P4+ until P1–P3 are trustworthy.

---

## 9. Client — Autonomy Centre (UI/UX logic)

New feature-flagged nav section inside the Command Centre; existing screens unchanged. The design problem is *input collection*: EAR has ten authorable constructs with a dependency DAG between them, and throwing ten distinct forms at a user would be unusable. The resolution comes straight from the ontology (§2) — **every EAR entity is the same shape: one plain-English narrative plus a few bindings to other entities.** So the entire authoring surface is one reusable pattern, not ten. The user writes prose; the runtime fills the judgment gaps; the UI's job is to make explicit-vs-judged legible.

### 9a. The input primitive — three field types, everywhere

Every editor is built from exactly three input kinds. Field-level detail lives in §5 (the `Ear*` models are the source of truth); this section governs *how* they are collected, not *what* they are.

| Type | Collects | Widget | Required? |
|---|---|---|---|
| Narrative | the generative statement — "what this is" | one prose field (`--font-voice`) | the only hard-required field on every entity |
| Binding | a reference to another authored entity | chip picker (type-ahead over existing entities) | optional — **blank = judged at runtime** |
| Structured | the few typed facts prose can't carry | small inputs (enum, safe-expression, toggle, key:value) | per-entity, mostly optional |

Authoring therefore feels like *stacking*, not configuring: write the narrative, drop chips for what to pin, leave the rest for the runtime.

### 9b. Per-entity collection map

| Entity (§5 model) | Narrative (required) | Bindings (chips) | Structured extras | Judged-if-blank → stage |
|---|---|---|---|---|
| Skill (`SKILL.md`) | what the agent is capable of | — | optional handler ref | — |
| Persona (`AgentPersona`) | standing instructions | Skills (multi) | — | — |
| Task (`EarTaskDefinition`) | the instruction | Supplier ↑, Customer ↓ | Inputs[], Outputs[], artifact | — |
| Workflow step (`TaskSequenceStep`) | what the step accomplishes | Persona (one) | condition, depends-on | persona → Delegator |
| Process (`EarProcess`) | **description** — emphasized; this is what Discovery matches | Workflows (ordered stack) | per-entry condition | order → Scheduler |
| Policy (`EarPolicy`) | the GRC statement | scope target (Process / Workflow) | category G/C/R, fallback expr, approval toggle | fallback → model judgment |
| Runtime (`EarRuntime`) | name + memory strategy | Processes, runtime-wide Policies | provider binding | provider → org default |
| Intent (`EarIntent`) | the request text | — | context facts (key:value), source | process → Discoverer/Selector |

### 9c. Judged-if-blank — the first-class UI state (the core idea)

Conventional builders force every binding to be filled. EAR's leverage is that the *runtime* judges the blanks, so the UI must make that visible and trustworthy through three chip states:

- **Solid chip** — explicitly bound by the author.
- **Dashed chip** — deliberately left for the runtime ("Delegator will assign", "Scheduler will order"). A valid state, not a warning.
- **Amber `[[name]]` chip** — an unresolved reference to something not yet authored. A real gap; blocks deploy.

This three-state grammar is what lets a user author **top-down** (leave bindings judged, deploy, refine) or **bottom-up** (pin everything), and see at a glance which is which. Same grammar on every editor — persona→skills, process→workflows, policy→process, step→persona.

### 9d. Mapping interactions (the verbs the ontology names)

- **Step → Persona** — drag a persona chip onto a step row, or pick from a dropdown; blank renders the dashed "Delegator will assign" chip.
- **Policy → Process** — attach from either side (a scope selector on the policy, or "add policy" on the process); the chip is tinted by GRC category.
- **Workflow → Process** — a stack builder: drag to order, inline condition field per entry; blank order defers to the Scheduler at composition.

### 9e. Two authoring modes

- **Guided** (first-run) — a bottom-up wizard following the dependency DAG (Skill → Persona → Workflow → Process → Policy → Runtime), each step unlocking the next. A wizard *over* the same editors, not a separate surface.
- **Freeform** (power) — an entity rail + canvas; author in any order, unresolved bindings become amber `[[placeholder]]` chips, a readiness panel tracks what dangles.

Decision (default for v1): ship Freeform + the readiness gate first; Guided layers on later.

### 9f. Intent capture is a separate surface

Authoring builds the stack; **Intent is runtime input** and lives in the **Intent Inbox**, not the editors. A composer collects intent text + typed context facts (key:value — these feed policy judgment) + source. Derived (fractal) intents from `delegate_steps` appear read-only as a tree under their root: watched, not authored. Each intent carries the live pipeline trace — discovered → selected → governed → running → goal verdict — and surfaces GoalKeeper blockers as plain phrases ("Waiting on your input" / "Waiting on an external system"), never the raw taxonomy.

### 9g. Deploy gate = EAR completeness, surfaced

`EarRuntime` cannot deploy until a readiness checklist is green — this is the guardrail that makes the judged-if-blank freedom safe:

1. every Process has a description (else Discoverer can't match it),
2. every step resolves — bound persona **or** dashed/judged, never amber,
3. every approval-gated Policy has a Checker route (Audit Queue),
4. a provider is bound (or an org default exists),
5. no `[[unresolved]]` chips remain.

Deploy stays disabled with an inline "N items to resolve" summary until green. This is EAR's completeness/legitimacy check made visible, not a new concept.

### 9h. Markdown round-trip (portability)

Split-pane: form/canvas left, live `process.md` / `policy.md` preview right. A binding entered in the form emits the `Skills:` / `(Persona)` / `Applies to:` line; the same file is what the EAR Python package loads — the LENS-authored stack is byte-portable to it. Decision (v1): preview is **read-only** (render from form state, no reverse parser); editable round-trip is a P6 nicety.

### 9i. Validation states & degraded mode

Amber `[[]]` = unresolved (blocks deploy); dashed = judged (valid, informational); solid = bound; conflict = red. When no model is bound, a degraded-mode banner marks the runtime — approval-gated actions are blocked, not fallback-approved (§12b), and the Intent Inbox flags affected intents rather than failing silently.

### 9j. Nomenclature & design language

Autonomy Centre section; entity rail Skills / Personas / Tasks / Workflows / Processes / Policies / Schedules / Runtime. Deployed / Audit Queue vocabulary (per CLAUDE.md §5). `glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30`; buttons `rounded-xl`; sidebar nav `font-semibold text-sm`; sentence case throughout.

---

## 10. Alerts & notifications

Not a new subsystem — the firing mechanism for the §12b residual-risk *monitors*. EAR consumes LENS's five existing notification rails one-way (same boundary rule as everything else); the only new code is one thin adapter. Builds in **P1**, the moment `ReasoningLog` exists, so no phase runs unobserved.

### 10a. Rails consumed (no new engine)

| Rail | Surface | EAR use |
|---|---|---|
| `emitToOrganization` / `emitToUser` (socket) | real-time UI | Intent Inbox live pipeline trace, Reasoning Trail updates |
| `AgentEvent` (`AgentEventType`, per-session) | structured session log | per-cycle stage events, session-scoped |
| `SupervisionEventService.publish` / `publishTransient` | supervision stream | governance/oversight events |
| `NotificationService` (+ APNs push, dedupe, `deriveSeverity`/`enhanceNotification`, `[MARKER]` convention) | durable per-user inbox + mobile push | human-action-required alerts |
| `EarReasoningEntry` (§5) | durable audit trail | permanent record every alert derives from |

### 10b. Alert taxonomy → severity · audience · channel

| EAR event | Severity | Audience | Channel(s) |
|---|---|---|---|
| Intent RECEIVED / DISPATCHED / RUNNING | low | — | socket only (live trace) |
| Goal **MET** | low | intent owner | socket + inbox (no push) |
| Goal blocker `needs_user_input` | high | owner | **inbox + push** + socket |
| Goal blocker `external_wait` | medium | owner | inbox + socket |
| Goal blocker `missing_evidence` | high | owner + Checker | inbox + supervision |
| Goal blocker `run_failed` | critical | owner + admin | **inbox + push** + supervision |
| Governor **approval-gated violation** | high/critical | Checker | **Audit Queue** (inbox + push) + supervision |
| **Degraded/fallback mode** (no model bound) | medium | admin | socket + inbox (advisory, no push — *visible, never silent*, §12b) |
| Budget / no-progress breaker tripped | high | owner + admin | inbox + supervision |
| **Divergence** (MET later REVIEWER-rejected) | medium | admin | supervision + analytics (batched — the §12b quality monitor) |

### 10c. Emission point — one, on the trail write

Every alert originates at `ReasoningLog.record()`. Alerting can't drift from what happened because it subscribes to the same write that produces the audit entry — a MET verdict cannot be recorded without the alert path seeing it.

```
ReasoningLog.record(stage, verdict, rationale)
   → EarReasoningEntry (durable) + ledger anchor
   → EarAlertService.route(entry): (stage, verdict, severity) → 10b table → emit on matched rails
```

`server/src/ear/alerts/ear-alert.service.ts` holds no logic of its own — pure mapping.

### 10d. Zero-migration path (preserves the §12a "no enum change" guarantee)

`NotificationType` is a required enum; naively adding `EAR_*` values would nick the guarantee. Instead, EAR's human-action alerts reuse **`REVIEW_REQUESTED`** (semantically exact — a human must review/act) with an `[EAR_GOAL_BLOCKED]` / `[EAR_APPROVAL_REQUIRED]` **marker prefix** — `NotificationService` already parses `[MARKER]` (`MARKER_REGEX`, `parseMarker`, `deriveSeverity`), so severity/dedupe/push/inbox come for free with **zero enum migration**. All non-inbox alerts (live trace, degraded advisory, divergence) ride socket/`AgentEvent`/supervision, which need no enum at all.

### 10e. Config (mirror `agentLoop`)

`org.settings.ear.alerts`: per-severity channel toggles, push opt-in, quiet hours, divergence-sample rate, degraded-advisory on/off. Absent → defaults (push only for high/critical human-action). Flag-gated with the module.

---

## 11. Housekeeping (do alongside P0)

1. **`EAR/` checkout** — it's an untracked foreign git repo inside the LENS tree (`?? EAR/`). Move to `../EAR` (peer) or add `EAR/` to `.gitignore` so `git add .` can't swallow a second repo. It is reference-only.
2. **CLAUDE.md** — add the §4 boundary rule; add Autonomy Centre rows to the §5 UI-language table.
3. **Feature flag** — `org.settings.ear.enabled` (mirrors `agentLoop`); Autonomy Centre hidden + all EAR stages inert when unset.
4. **iOS** — Autonomy Centre is out of iOS parity scope.

---

## 12. Guarantees and residual risks

A risk is only "mitigated" if **something enforces it** — a test, a constraint, a hard ceiling — not a paragraph asserting it holds. The items below that are eliminated by construction are listed as **guarantees with their enforcer** (they are design, not risk). Only what genuinely survives enforcement is a residual risk.

### 12a. Design guarantees (eliminated — each needs its enforcer to actually be gone)

| Guarantee | Enforcer (build this, or it's still a risk) |
|---|---|
| No double-drive with existing loop | EAR dispatches only non-AUTONOMOUS tasks; existing loop stands down on the `isDeadProcess` authority rule. **Enforcer:** unit test asserting (a) every `EarDispatch` task is non-AUTONOMOUS at creation, (b) `agent-loop` ignores tasks whose `taskId` is in `EarDispatch`. Regression fails loud. |
| Bounded loop (no runaway) | **Enforcer:** hard ceiling in code — `EarDispatch.continuations ≤ maxContinuations`, `reworks ≤ maxReworkCycles`, checked before every re-dispatch; no-progress breaker at `noProgressStreak ≥ 2`. Ceilings are `if` guards, not model-dependent. |
| No governance bypass on continuation | **Enforcer:** GoalKeeper's re-dispatch path calls `Governor.judge` before spawn — same code path as first dispatch, no separate "continuation" branch that could skip it. Covered by a test that a policy-violating continuation is blocked. |
| Zero schema impact on existing tables | **Enforcer:** `EarDispatch` join holds the `taskId` by value with no relation added to `Task`; migration adds only `ear_*` tables. CI schema-diff shows no change to existing models. |
| Naming/boundary integrity | **Enforcer:** CLAUDE.md boundary rule + `Ear`-prefix; lint/import check that nothing under `server/src/` outside `ear/` imports from `ear/`. |

If any enforcer above is not built, move that row back to §12b — an unenforced guarantee is a residual risk wearing a badge.

### 12b. Residual risks (survive enforcement — accepted, bounded, monitored)

| Residual risk | Why it can't be designed away | Bound + monitor |
|---|---|---|
| **Model judges wrong** — GoalKeeper says MET when not; Discoverer picks wrong process; Governor misses a violation | The premise *is* "the model judges." Judgment error is irreducible, not a bug to fix | Blast radius bounded by existing controls: REVIEWER + Audit Queue catch bad completions; approval-gated policies require human waiver; every verdict + rationale on the trail (`EarReasoningEntry`) for after-the-fact audit. Monitor: sample MET verdicts vs. REVIEWER rejections; alert on divergence |
| **Silent degraded-judgment in fallback mode** — offline fallbacks (keyword Discoverer, `fallbackExpr`-only Governor) don't fail, they decide *worse* | Fallback keeps the system usable without a model — but a confident bad decision is worse than a stop | Fallback mode is flagged on the intent (`status`/reasoning entry marks `degraded`); **approval-gated actions are blocked, not fallback-approved**, when no model is bound. Visible in Intent Inbox, never silent |
| **Intent misclassification at entry (v2)** — Discoverer routes a root intent to the wrong process, or none | Free-text intent matching is inherently lossy | v2-only (P5). Selector surfaces low-confidence matches to a human queue rather than auto-dispatching; no-match → surfaced, never guessed |
```
