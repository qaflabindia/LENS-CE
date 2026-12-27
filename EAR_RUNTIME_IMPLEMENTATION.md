# EAR Runtime — Implementation Plan

**Scope:** Re-express the LENS *autonomous* agent runtime as a fully-named EAR
pipeline, additively and behind a flag, with **zero change to the existing
flow** at the task, capability, skill, and schedule levels.

**Status:** Final — v1.0 (2026-06-25). Document only; implementation begins at
Phase 0 on approval. Supersedes prior drafts.
**Applies to:** `runtimeMode: 'task'` only (autonomous / background execution).
**Does not touch:** interactive chat, and the four protected subsystems below.

---

## 1. Objective

The runtime is an **inference-minimising, trigger-gated dispatcher**. Its
steady state burns zero tokens; it wakes the reasoner only when a trigger
fires and only after deterministic routing has failed to answer.

Every implementation decision is taken at the intersection of three axes:

| Axis | Meaning |
|---|---|
| **Time** | wall-clock to a committed decision; number of sequential LLM round-trips on the critical path |
| **Cost** | money — tokens × price + infra |
| **Energy** | inference compute burned + operator attention spent |

**Governing rule.** The single lever that wins on all three at once is *not
calling the LLM*. So the runtime exhausts deterministic answers (declared
policy keys, expression evaluation, cursor-driven plans, cached judgments)
before it is allowed to reason. Because autonomous mode has no human waiting,
the **arbitration rule** is: optimise **cost + energy first; spend time only
on triggers explicitly marked time-critical** — which autonomous runs are not.

### Non-negotiable principles (inherited from LENS + EAR)

1. **Declarations are natural language, never hardcoded.** Skills, personas,
   task steps, processes and governance policies are authored as plain-English
   markdown the runtime reasons over — not enums, handlers or decision trees.
   Deterministic accelerators are *inferred and cached* from the prose, not
   hand-coded (see §4.3).
2. **Provider-agnostic.** All model access stays behind `provider.factory.ts`.
   No SDK imports outside the sanctioned provider directories. (EAR's
   `ModelBinding` ≈ LENS `AgentProviderConfig` + `createAgentProvider`.)
3. **Deterministic fallback everywhere.** Every judgment-laden stage runs with
   no LLM configured, via a dependency-free fallback. Tested against
   `mock-agent-provider`.
4. **Additive, opt-in, reversible.** The new runtime is a *second* runner
   selected behind a flag; the existing runner stays byte-for-byte the default.
5. **No regression at the four seams** (§3). They are call-out targets, never
   edited.

---

## 2. Background — what we are borrowing from EAR, and what we are not

EAR (`qaflabindia/EAR`, Python/DSPy, 1,830 LOC) is a clean reference model:
a declarative stack reasoned over a named pipeline, with a four-layer memory
split. A full read of its source produced the following findings, which this
plan resolves **at the root** rather than copying:

| EAR finding | Decision for LENS |
|---|---|
| **C1** `reason()` can fire 5–8 LLM calls/intent (one policy-judgment per policy, + discovery + reason + explain) | **Do not copy.** Governor is deterministic-first + relevance-filtered + batched (§7.1). |
| **C2** Policy LLM path ignores the cheap `fallback_expression` even when decisive | **Invert:** evaluate the expression first; LLM only on absence/indeterminacy (§7.1). |
| **C3** EAR never *executes* — "Executor/Performer" only return a decision string | **LENS already wins here.** Keep `LensCapabilityExecutorService` as the real Executor; EAR is the control skeleton only. |
| **C4** `Experience` keys on `str(decision)` → meaningless for free-text decisions | **Separate** an `outcome` (an agent-inferred, cached label — not a hardcoded enum) from the free-text rationale; aggregate on `outcome` (§7.2). |
| **C5** The compiled/optimised reasoner path is memory-blind | **One** `ContextAssembler`; every reasoning path consumes it (§7.2). |
| **S1** `Recaller` doesn't feed reasoning; memory rendered twice | Recaller is the single recall; reasoner and Evidence consume the same object (§7.2). |
| **S8** In-memory only; ephemeral | All four memory layers persist via Prisma (§8). |

**Adopt wholesale:** the Evidence / Memory / Experience / Adaptation taxonomy,
the deterministic-fallback contract, the named-pipeline decomposition, the
safe-expression evaluator pattern for offline policy.

**Explicitly not ported:** DSPy/GEPA (Python). LENS reasoning stays on its
provider factory; reasoner self-improvement maps to the existing TS
`skillopt-engine.service.ts` (ReflACT), not GEPA.

---

## 3. Scope and firewall — the four protected subsystems

The decomposition lives **between** `AgentRunControlService.execute()` and
`LensCapabilityExecutorService`. That region touches none of the owners below.

| Level | Single source of truth (verified) | Firewall rule |
|---|---|---|
| **Task** | `governance/task-status-policy.ts` — *"Any change to the lifecycle rules must happen here and nowhere else."* (`TASK_STATUS_TRANSITIONS`, `DEAD/TERMINAL_TASK_STATUSES`, `evaluateCapabilityForTaskStatus`) | **Not edited.** Every stage reads/transitions task status *through* this module, as today. |
| **Capability** | `capabilities/capability.registry.ts` + `LensCapabilityExecutorService` + `handlers/*` | **Not edited.** EAR's "Executor" *is* `LensCapabilityExecutorService.execute()`. No new/renamed/re-schema'd capabilities. |
| **Skill** | `SkillService` + skill handlers + ASI `allowedSkills` pool check | **Not edited.** Pool-halt preserved verbatim as a Governor sub-check. No `SKILL.md`/`SkillDefinition` changes. |
| **Schedule** | BullMQ worker → `AgentRunControlService.execute(payload)`; cron via `agent-cron.service.ts` | **Not edited.** Scheduling is entirely upstream; `execute(AgentRunJobPayload)`'s contract is preserved, so the scheduler cannot observe a difference. |

### The opt-in mechanism (already in the codebase)

`AgentRunControlService` injects its runner:

```
AgentRunControlServiceConfig { runnerFactory?: LoopRunnerFactory }   // existing
this.runnerFactory = config.runnerFactory ?? buildDefaultRunner       // existing
```

The EAR runtime ships as a **second factory** `buildEarRunner`, selected by an
org-level flag. **Flag off → the live path runs the exact same code as today.**
No fork in production until deliberately enabled, per org.

---

## 4. Conceptual model

```
Prompt → Skill → Persona → Workflow → Process → Policy → Runtime → Reasoning
```

- **Prompt** — the instruction atom (text in `SkillDefinition`/`SkillStep`).
- **Skill** — a stacked prompt = a capability (`SkillDefinition` + `SKILL.md`).
- **Persona** — *who*: an AI agent identity with a skill pool + instructions
  (`AgentPersona`).
- **Workflow** — ordered steps delegated to personas (`TaskSequence` + steps).
- **Process** — a reusable stack of workflows *(new; deferred — see §9)*.
- **Policy** — governance attached to runtime/process/workflow.
- **Runtime** — holds processes, policies, model binding, the four memory
  layers; runs each intent through one bounded reasoning cycle.
- **Reasoning** — the deliberation producing a decision + evidence.

### The three orthogonal axes (do not conflate)

| Concept | What it is | Values | Source |
|---|---|---|---|
| **Persona** | the agent identity | `AgentPersona` (AGI/ASI) | `agent_personas` |
| **Role** | the maker-checker lane it acts in | `RECEIVER / DOER / REVIEWER` | `AgentRole` |
| **Authority mode** | how much autonomy it has | `DEFAULT / SUPERVISED / EDIT / AUTONOMOUS` | `governance/authority-mode.ts` |

One Persona is assigned to a step, **in a Role**, **under an Authority mode**.
Autonomous mode = `authorityMode === 'AUTONOMOUS'`, the only mode where the
workflow cursor auto-dispatches an AI step. ("Approver" = a REVIEWER exercising
`approve_task`; "observer/receiver" ≈ `RECEIVER`. Neither is a separate role.)

### 4.3 Declarations are natural language — never hardcoded

The authored source of truth for every input is a plain-English markdown
document the runtime reasons over. Nothing is hand-coded into enums, handlers
or decision trees:

| Declaration | Describes (in prose) | LENS today |
|---|---|---|
| `SKILL.md` | a capability | **exists** — frontmatter + NL body |
| `Persona.md` | the skills a persona stacks + standing instructions | `AgentPersona` (formalise as NL) |
| Task steps | the ordered steps of a task | `TaskSequenceStep.instruction` (already NL) |
| `Process.md` | the sequence of tasks/workflows | new (NL) |
| `Policies.md` | controls & guidelines | new (NL) — *governance* policy, see below |

**Reconciling NL-first with the time/cost/energy objective.** Per-cycle NL
inference is the expensive path; hardcoding is the forbidden one. The runtime
takes neither: it **infers cheap deterministic projections from the NL once,
caches them against the document version, and reuses them** until the document
changes.

- A policy's applicability keys, a process's outcome-label space, a policy's
  boolean projection — all are **derived from the prose, not authored**.
- Inference is **amortised** (authoring / first-encounter time), not paid every
  cycle. A changed `.md` invalidates its cache and is re-inferred.
- Derived projections are **human-confirmable via the Audit Queue** before they
  bias execution — surfacing inference, never silently hardcoding it.

This is faithful to both EAR (the user stacks prose; the runtime reasons) and
the objective (never re-reason what a cached projection already answers).

**Lifecycle policy ≠ governance policy** (a distinction the rest of this plan
now respects):

- **Lifecycle policy** — the maker-checker integrity rules (claim → submit →
  approve, terminal states) — is a *structural safety invariant*. It stays
  hardcoded in `task-status-policy.ts` (a protected seam), is not a business
  rule, and is never NL-inferred.
- **Governance policy** — `Policies.md` ("purchases over $400 escalate", "loan
  ≤ $75k") — is the NL-authored, inferred layer. This is EAR's `Policy`, and the
  Governor (§7.1) reasons over it. It can never override a lifecycle invariant.

---

## 5. The canonical autonomous flow

```
0. SCHEDULE (upstream, unchanged)
   BullMQ/cron → AgentRunControlService.execute(payload).
   Only a Persona with authorityMode = AUTONOMOUS, on a READY AI step,
   is auto-dispatched by the workflow cursor.

1. INTENT ← from the Task
   Goal = Task description + current TaskSequenceStep instruction
        → seeds AgentRunInput.prompt / systemPrompt.

2. GOVERN FIRST  (policies are up front, not a wrapper)
   Governor gates on: Role (capability allowedRoles) · Task status
   (task-status-policy) · Tenant policy (AgentGovernanceService /
   tenant-agent-policy) · ASI skill-pool whitelist.

3. RECALL skills + context
   Recaller pulls Memory/Experience/Adaptation + loads the necessary skills
   (skills_list/skill_view, bounded by the persona's pool) + task context.

4. REASON  (the runtime supplies reasoning)
   Deliberator reasons over intent + persona instructions + stacked skill
   prompts + recalled context → decides the next capability calls.

5. DELEGATE & PERFORM — NO CHANGES
   The Persona performs via capabilities/handlers (LensCapabilityExecutorService).
   Maker-checker advances by status transitions:
     DOER: claim → submit (maker) · REVIEWER: approve/reject (checker) ·
     RECEIVER: tracks (read-only).
   Agent-maker → agent-reviewer on high-risk paths needs ledger-verified quorum.

6. AUDIT & REMEMBER
   Decider → Validator → Auditor (anchor evidence to GASTI/Fabric)
   → Memory store (AgentTurn + memory provider).

7. EVOLVE & OPTIMISE — post-cycle, throttled, human-gated
   Learner folds into Experience; Adapter distills an Adaptation; both surface
   skill evolve/optimise proposals to self-evolution / skillopt. Skill changes
   go through the Audit Queue — never applied silently mid-task.
```

---

## 6. Stage → component mapping (verified)

Two-tier classification per the §1 objective: **free** stages run always at
zero tokens; **trigger-gated** stages reason only when a trigger fires *and*
the deterministic path is indeterminate.

| Stage | Tier | Wraps (verified) |
|---|---|---|
| Governor | free → gated | `AgentGovernanceService` + `tenant-agent-policy.service.ts` + skill-pool check; gates at `tool-call-loop.ts:467` (pre-run) and `:962` (per-call) |
| Initializer | free | `createAgentProvider` + `resolveProviderCredentials` (built once in `buildEarRunner`) |
| Discoverer / Selector / Composer / Scheduler | free | **pass-through over the existing `TaskRun`/`TaskSequence` cursor** — autonomous mode runs a pre-authored plan; identity wrappers, **zero new inference** |
| Orchestrator | free | the `while (!loopDone)` loop |
| Recaller | free | `memory/index.ts` `prefetch()` |
| Performer → Deliberator | gated | `provider.run()` stream (`tool-call-loop.ts:752`) |
| Decider | free | `done`-event handler (`:777`) |
| Validator | free | `capability-input-coercer.ts` + registry schema check |
| Executor | free | `LensCapabilityExecutorService.execute()` (`:1018`) — **untouched** |
| Explainer | gated | **new** prose layer (fallback: f-string) |
| Auditor | free | `services/audit-anchoring.service.ts` (GASTI/Fabric; `ctx.anchoringFailureMode`) |
| Memory (store) | free | `PrismaTurnStore` → `AgentTurn` + `memory/index.ts` `onSessionEnd()` |
| Learner | free | **new** Experience aggregation (hooked on `onSessionEnd`) |
| Adapter | gated | **new** Adaptation on cadence; *feeds* `skillopt-engine.service.ts` |

**Cross-cutting (not a stage; kept as-is):** `tool-loop-guardrail.ts` is the
strategy-evolution / no-progress trigger, not a policy gate — it remains a
runtime safety supervisor mapped to a *trigger*.

---

## 7. Root-cause design decisions

### 7.1 Governor — frugal by construction (resolves C1, C2)

- **Applicability filter (zero tokens).** Each policy's **context keys are
  inferred from its NL statement and cached** (not hand-authored). Policies
  whose keys are absent from the intent context are never evaluated.
- **Deterministic-first.** For applicable policies, evaluate the boolean
  `fallback_expression` via a safe AST evaluator (no `eval`/`exec`). A decisive
  pass/fail terminates with zero tokens.
- **Batched residual judgment.** Only policies with no expression, or whose
  expression is indeterminate, escalate to the LLM — as **one** batched
  judgment over the residual set, never one call per policy.
- Worst case becomes *at most one* policy LLM call; common case is zero.

### 7.2 Reasoning context — one assembler, inferred outcome label (resolves C4, C5, S1)

- **`ContextAssembler`** is the single place that builds the reasoning context
  from Recaller output (Memory + Experience + Adaptation). Every reasoning path
  consumes it; none assembles its own → no path is memory-blind.
- **Decision shape** = `{ outcome: <agent-inferred label>, rationale: <free
  text>, payload }`. The label space is **inferred and cached from the Process/
  Policies NL**, not a hardcoded enum. `Experience` aggregates on `outcome`, so
  patterns form even when rationales are unique free text.
- **Recaller** performs the single recall; both the reasoner and the Evidence
  record consume that same object (no double rendering).

### 7.3 Durability (resolves S8)

The four memory layers persist via Prisma and are reconstructable after a
restart. EAR's in-memory dataclasses are the reference model, not the storage
model.

---

## 8. Data model (additive only)

New tables; **no modification of existing tables** (additive migrations cannot
affect the live flow). Written only by the EAR path; inert when the flag is off.

| Layer | New model | Holds |
|---|---|---|
| Evidence (why) | `AgentDecisionEvidence` | basis, sources (policies cleared, plan, recalled memory), confidence — linked to `AgentSession`/`AgentTurn` |
| Experience (pattern) | `AgentExperience` | per persona/process: observation count, `outcome` counts, evidence refs |
| Adaptation (how to change) | `AgentAdaptation` | distilled insight, confidence, evidence_count, cadence marker |
| Policy *(deferred, §9)* | `AgentPolicy` | NL `statement` (source of truth) + *inferred/cached* applicability keys + optional boolean projection |
| Process *(deferred, §9)* | `AgentProcess` | NL `description` (source of truth) + ordered `TaskSequence` refs + *inferred/cached* outcome labels |

The NL document is canonical for `Policy`/`Process`; every structured column is
a cache derived from it (§4.3), versioned to the document and re-inferred when
it changes — never hand-authored. Evidence and Adaptation that drive skill
changes route through the existing Audit Queue before application.

---

## 9. Explicitly deferred (not in this plan)

- **Discovery-driven orchestration.** Real `Discoverer/Selector/Composer`
  behaviour (intent → ranked Processes → composed plan) is **deferred**.
  Autonomous mode keeps the cursor-driven plan as a pass-through, so the
  alignment adds **zero new inference** vs today and cannot regress dispatch.
- **`Process`/`Policy` as first-class declarative records** beyond the inert
  tables above.
- **Interactive chat** alignment.
- **Making EAR the default runner** (a separate cutover decision after
  sustained equivalence + measured frugality in production).

---

## 10. Phased plan

Each phase is independently shippable; **the live flag stays OFF until Phase 6.**

### Phase 0 — Contracts & fallbacks
- New package `cognition/ear/` — stage interfaces, deterministic default impls,
  the four memory-layer types (in-memory mirrors). Unit-tested against
  `mock-agent-provider`.
- Lands together with Phase 1 so nothing is unused (per LENS code style).
- **Exit:** `tsc` clean; tests green with no API key.

### Phase 1 — `buildEarRunner` skeleton = behaviour-equivalent pass-through
- New factory composing the stages but delegating to the **same** executor,
  governance, `task-status-policy`, `PrismaTurnStore`, skill-pool logic.
- Selected only when the org flag is on.
- **Exit:** golden-trace equivalence with `buildDefaultRunner` (§11); existing
  suites unmodified and green; flag default off.

### Phase 2 — Governor frugality (C1/C2)
- Applicability filter + expression-first + batched residual judgment, on the
  EAR path only.
- **Exit:** identical allow/deny decisions vs default; strictly fewer
  inferences (assert call-count reduction).

### Phase 3 — Four-layer memory loop (C4/C5/S1)
- Additive Prisma models (Evidence/Experience/Adaptation). Single
  `ContextAssembler`; inferred/cached `outcome` label (§7.2). Learner on
  `onSessionEnd`; Adapter on cadence feeding (not replacing) `skillopt-engine`.
- **Exit:** a second similar autonomous run demonstrably receives prior
  Experience/Adaptation context; default path unchanged.

### Phase 4 — Deliberator/Decider/Validator extraction
- Extract the provider-turn / decision / validation sub-steps from the loop
  body **within the EAR path**. Default path remains the monolith.
- Highest internal-risk cut; gated by golden-trace + the e2e suite running both
  runners.
- **Exit:** golden-trace equivalence maintained on the EAR path.

### Phase 5 — Explainer, Auditor, trigger formalisation
- New Explainer prose layer (f-string fallback); Auditor wraps
  `audit-anchoring.service.ts`; trigger taxonomy formalised (budget, guardrail,
  operator message, adaptation cadence, scheduled wake).
- **Exit:** evidence carries an explanation; anchoring behaviour unchanged.

### Phase 6 — Cutover decision (separate approval)
- Only after sustained equivalence + measured cost/energy wins in production.
- Per-org enablement, then default flip. Reversible.

---

## 11. Regression-safety contract (acceptance gate)

The EAR path is only allowed to differ from the default path in **internal
structure**, never in observable behaviour at the four seams.

1. **Existing suites stay green, unmodified:** `agent-run-e2e.test.ts`,
   `tool-call-loop.test.ts`, `capability.registry.test.ts`,
   `agent-governance.service.test.ts`, `tenant-agent-policy.service.test.ts`.
2. **Golden-trace equivalence:** the same `AgentRunJobPayload` through
   `buildDefaultRunner` and `buildEarRunner` must produce an identical ordered
   trace of:
   - `executor.execute` calls (name + input),
   - task-status transitions,
   - published events,
   - checkpoint writes.
   Phase 2 relaxes only the *LLM-call count* (frugality), never these four.
3. **Every existing autonomous behaviour maps to a stage** (no behaviour
   dropped):

| Existing behaviour (`tool-call-loop.ts`) | Survives in |
|---|---|
| Dead-process guard (`:371`, `:519`) | Orchestrator pre-cycle |
| Pre-run gate 2/3 (`:467`) | Governor |
| Budget guard (`:631`) | Governor (cost gate) / trigger |
| Compaction (`:684–715`) | Recaller/context stage |
| Lazy tool loading (off for task) | unchanged |
| Provider stream + token usage (`:752`) | Deliberator |
| Per-tool governance (`:962`) + human checkpoint | Governor |
| Guardrail evolution (`:1042`) | Supervisor trigger (unchanged) |
| Step-delegation suspend (`:1088`) | Orchestrator |
| ASI skill-pool halt (`:1136`) | Governor |
| Operator-message poll (`:335`/`:1199`) | Orchestrator trigger |
| Checkpoint persistence (all kinds) | Orchestrator |
| Turn persistence → `AgentTurn` | Memory-store |

If a behaviour has no home, the decomposition is wrong.

---

## 12. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Internal extraction (Phase 4) subtly changes ordering | Golden-trace equivalence as a hard gate; flag off in prod |
| Frugal Governor changes a policy outcome | Phase 2 asserts identical allow/deny vs default before merge |
| New tables/migrations affect existing flow | Additive-only; no existing-table edits; EAR path is sole writer |
| Unused-code drift (LENS style) | Phase 0 lands with its Phase 1 consumer; nothing unreferenced |
| Provider-agnosticism erosion | All model calls via `provider.factory.ts`; lint rule on SDK imports |

---

## 13. Open decisions (log)

- **Decision — declarations are NL, never hardcoded:** Skills/Personas/Process/
  Policies are authored as markdown; deterministic projections are inferred and
  cached from them (§4.3), human-confirmable via the Audit Queue.
- **Decision — outcome vocabulary:** an agent-inferred, cached outcome label
  (not a hardcoded enum), with free-text rationale alongside.
- **Decision — policy applicability:** context keys are inferred and cached from
  the NL statement (not hand-authored), enabling the zero-token relevance filter.
- **Decision — lifecycle vs governance policy:** lifecycle invariants stay
  hardcoded in `task-status-policy.ts` (protected seam); governance policy is
  NL-authored and inferred — and can never override a lifecycle invariant.
- **Decision — latency vs cost/energy:** autonomous path optimises cost+energy;
  buys time only on triggers marked time-critical (none, in autonomous mode).
- **Open:** persistence cadence for Experience (per-session vs batched) —
  defer to Phase 3 measurement.

---

*This plan changes no existing behaviour until Phase 6 is separately approved.
Phases 0–5 are additive, behind an off-by-default per-org flag, and gated by
golden-trace equivalence at the task / capability / skill / schedule seams.*
