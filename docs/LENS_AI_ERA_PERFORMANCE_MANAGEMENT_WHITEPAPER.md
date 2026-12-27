# From Activity Management to Governed Contribution Management

## How LENS Resolves the AI-Era Performance-Management Crisis

**Status:** Draft for internal and partner review
**Date:** 1 July 2026

---

## Abstract

Generative AI has severed the assumption every performance-management system was built on: that effort, output, skill, and reward move together. A weak employee with a capable model can now produce polished, confident work; a strong employee who validates carefully can look slower than a careless one who ships AI output unread. Attribution collapses, measurement gets noisy, assessment gets harder, and reward becomes politically dangerous. This paper states the problem in management terms, then shows — file by file — how the LENS Agentic Command Center's data model and governance stack already implement the fix: a work ledger instead of surveillance, six measurable value layers instead of activity counts, maker-checker separation instead of self-attested output, and a reward basis of accepted contribution instead of AI theatre. We close with the two gaps in the current implementation and what closing them requires.

---

## Part I — The Problem: Why AI Breaks Performance Management

### 1.1 The old model and why it worked

For decades, performance management ran on a simple, mostly-true chain:

> more effort → more output → better performance

A manager could watch hours, watch output, and infer competence. It was imprecise, but the three variables moved together closely enough that the inference held.

### 1.2 What AI does to the chain

AI decouples the variables. The same task now produces four distinct patterns depending on who is doing it and how:

| Employee profile | AI usage | Result |
|---|---|---|
| Same employee, better AI leverage | Heavy, skilled | 5x output, genuinely higher value |
| Weak employee | AI polish, unvalidated | Fake competence — confident, wrong |
| Strong employee | AI-assisted, carefully validated | Slower, but safer and more trustworthy |
| Careless employee | AI speed, no review | Beautiful garbage at scale |

Watching output volume can no longer distinguish these four. This is not a training problem or an adoption problem — it is a measurement-architecture problem. McKinsey's 2025 workplace AI research found that nearly all enterprises are investing in AI but only about 1% consider their deployment mature, identifying leadership and operating-model readiness — not employee adoption — as the actual bottleneck. Microsoft's 2025 Work Trend Index reaches the same conclusion from the other direction: firms are moving toward human-agent teams, but the work itself, and how it is measured, has to be redesigned first.

### 1.3 The four management headaches

**Attribution collapses.** Who did the work — the employee, the model, a shared prompt library, a manager's instruction, or institutional knowledge encoded months earlier? Without a record of *how* a task was performed, credit and accountability are both guesses.

**Measurement becomes noisy.** Volume goes up. Truth and value do not necessarily follow. A person can generate more decks, more code, more analysis, without producing more of anything a business actually needs.

**Assessment becomes harder.** AI hides weakness and can mask strength. A mediocre thinker can generate fluent language. A strong thinker may look slower precisely because they are validating, checking risk, and correcting the model — the exact behavior that should be rewarded.

**Reward becomes politically dangerous.** Reward speed alone and you reward recklessness. Punish AI use and you punish productivity. Reward AI use blindly and you reward prompt theatre — the appearance of leverage with none of the governance.

The old question — *"Did the employee work hard?"* — is no longer answerable in a way that matters. The question that replaces it:

> **"Did the human-AI system produce reliable, useful, governed value?"**

Answering that question requires four things, in order: a record of what actually happened, a measurement model with enough dimensions to separate volume from value, an assessment process that isolates human judgment from AI output, and a reward function that pays for accepted contribution instead of activity.

---

## Part II — How LENS Implements the Fix

LENS is not a task tracker with an AI feature bolted on. Its data model was built around a **Maker-Checker-Client** discipline in which humans and AI Personas occupy the same task lifecycle under the same audit obligations. That discipline turns out to be a near-exact structural answer to Part I. What follows is grounded directly in the codebase, with file references, not a conceptual analogy.

### 2.1 Record — a work ledger, not surveillance

The problem statement is explicit that recording should mean work evidence, not keystrokes or idle time. LENS's `Task` model ([`server/prisma/schema.prisma:1303`](../server/prisma/schema.prisma)) already encodes the evidence categories the problem calls for, as first-class fields rather than an app-layer log:

| Evidence category needed | LENS field / mechanism |
|---|---|
| Intent, task type, complexity | `title`, `description`, `type: TaskType`, `standardQty`, `standardTime` (the declared baseline every actual is measured against) |
| AI involvement | `agentAuthorityMode: SUPERVISED \| DEFAULT \| AUTONOMOUS`, resolved per task in [`agents/governance/authority-mode.ts`](../server/src/agents/governance/authority-mode.ts) |
| Human contribution | `narration` — required on submission as an "execution narration and evidence summary" ([`agents/capabilities/task.capabilities.ts:30`](../server/src/agents/capabilities/task.capabilities.ts)) |
| Output delivered | `output` field on submission, plus a dedicated `SUBMIT_VISUAL_EVIDENCE` capability that attaches a screenshot or diagram with a SHA-256 integrity hash ([`task.capabilities.ts:181`](../server/src/agents/capabilities/task.capabilities.ts)) |
| Review trail | `reviewerId`, `TaskFeedback` model, and the `APPROVE_TASK` / `REJECT_TASK` / `REQUEST_REWORK` capabilities, each marked `requiresHumanCheckpoint: true` |
| Outcome evidence | `errorType: SELF_CORRECTION \| CLIENT_REPORTED`, `errorQty`, `clientRating`, `clientRatingFeedback`, `clientRatedAt` |

This satisfies the paper's central recording requirement directly: the system never asks "was the employee online," it asks "what was attempted, with how much AI leverage, validated by whom, accepted by whom, at what error cost."

### 2.2 Measure — the six layers, already instrumented

Part I calls for six measurement layers: outcome value, quality, speed, judgment, AI leverage, and governance. LENS has a concrete mechanism for five of the six today:

- **Quality.** `RagasResponseScoringService` ([`agents/evaluation/ragas-response-scoring.service.ts`](../server/src/agents/evaluation/ragas-response-scoring.service.ts)) runs an LLM-judge pass over agent output and scores `answerRelevancy`, `faithfulness`, and `contextEntityRecall`. This is a machine-computed hallucination/accuracy signal — the paper's "Accepted Output Rate" and "hallucination rate," produced automatically rather than self-reported.
- **Rework cost.** `errorType: SELF_CORRECTION` vs. `CLIENT_REPORTED` is precisely the paper's distinction between "caught before delivery" and "exported pain downstream." Paired with `errorQty` and `actualHours` vs. `standardTime`, this is a direct input to a `Rework Cost = reviewer hours + correction hours + delay cost` computation.
- **Speed, quality-adjusted.** `actualHours` / `actualQty` against `standardTime` / `standardQty` gives cycle time per unit of declared complexity, per persona — speed that can be divided by acceptance rate rather than read on its own.
- **AI leverage.** `agentAuthorityMode` is a declared, auditable dial — not an inferred behavior — between the paper's "casual user" and "AI supervisor / workflow architect" categories. Every task states which leverage mode produced it.
- **Governance.** `AgenticLedgerService` ([`server/src/ledger/agentic-ledger.service.ts`](../server/src/ledger/agentic-ledger.service.ts)) anchors `TOOL_INVOCATION` (pre-execution commitment — tool name and input hash anchored *before* dispatch), `SESSION_SEALED` (terminal-state capsule hash), and `STEP_SIPOC_LOGGED` events to a Hyperledger Fabric ledger. This makes the governance layer tamper-evident rather than merely logged in an application database — the difference between an audit trail and an audit trail that can be altered after the fact.

**Outcome value** — revenue influenced, cost saved, decision improved — is the one layer LENS does not compute automatically; it depends on business context the platform cannot infer from a task record alone. `clientRating` and `clientRatingFeedback` capture accepted/rejected value at the task level, but they are not yet rolled up into a portfolio-level value metric.

### 2.3 Assess — Maker-Checker enforces the separation Part I demands

The paper's assessment section asks four questions: what value was created, what did the human add, what risk did the person control, what capability did they build. LENS enforces the second and third structurally, not as a manager's judgment call after the fact.

`APPROVE_TASK`, `REJECT_TASK`, and `REQUEST_REWORK` are all scoped `allowedRoles: ['REVIEWER']` and flagged `requiresHumanCheckpoint: true` ([`task.capabilities.ts:57–90`](../server/src/agents/capabilities/task.capabilities.ts)). A Doer — human or AI Persona — cannot approve its own output. The Reviewer's feedback text on a rejection or rework request *is* the recorded judgment evidence, stored separately from the Doer's narration and output. This is the platform-level answer to "what did the employee notice that AI did not": it is not inferred, it is a mandatory, separately-authored field.

`tenant-agent-policy.service.ts` and `tool-loop-guardrail.ts` further bound what an AI Persona is permitted to touch per organization, so "AI executed" vs. "AI drafted, human validated" is an enforced authority boundary, not a self-reported label an employee could inflate.

### 2.4 Reward — the aggregation layer already exists

`OrganizationMetricsService.getDashboard()` ([`server/src/services/organization-metrics.service.ts:50`](../server/src/services/organization-metrics.service.ts)) rolls per-task `MetricEvent`s into org-level aggregates rather than accumulating raw activity counters. Combined with `clientRating` and `errorType` at the task level, an organization can already compute the paper's proposed contribution formula —

> Net Contribution = Accepted Value − Human Time Cost − AI Cost − Review Cost − Rework Cost − Risk Cost

— for any persona, without adding new instrumentation. The fields exist; the aggregation service exists; what remains is a product decision about scoring weights, not a data-model gap.

This is also the direct answer to the paper's warning against rewarding AI theatre: because `agentAuthorityMode`, `errorType`, and reviewer feedback are all independently recorded, a system built on this ledger cannot reward "used AI the most" or "produced the most" as proxies — the acceptance and rework fields make hollow volume visible immediately.

---

## Part III — What Is Not Yet There

Two elements of the reward-and-measurement model in Part I are not yet closed by the current schema, and should be treated as the next increment rather than a claim already satisfied:

1. **AI cost attribution.** `agentAuthorityMode` records leverage *mode* but no field currently joins per-task compute/token cost to the `Task` record, so the paper's `AI Leverage Efficiency = Accepted Value / (Human Time + AI Cost + Review Cost)` cannot be computed end-to-end today. Usage data exists in `provider-usage.service.ts` but is not joined to `Task`.
2. **Reusable-capability credit.** Nothing currently credits the human author of a skill or workflow that other Personas or employees subsequently reuse — the paper's "Workflow Architect" tier, the highest-value category in the classification. `agents/self-evolution/skillopt-engine.service.ts` tracks skill-optimization trajectories at the system level but does not attribute improvement back to the human who authored the underlying skill.

Both are additive: a `taskProviderCost` join and a `skillAuthorship` credit on the skill registry, not a redesign of the existing ledger.

---

## Conclusion

The old performance-management question — *are people working* — cannot survive an environment where output volume is decoupled from value, skill, and effort. The question that replaces it — *is the human-AI system producing reliable, governed value, and who is improving the system* — requires a platform that records evidence instead of activity, measures quality and governance alongside speed, separates human judgment from AI output structurally, and rewards accepted contribution rather than AI theatre. LENS's `Task` model, capability-level checkpoints, RAGAS scoring, and Hyperledger-anchored ledger already implement most of this discipline as data-model primitives. The remaining gap — cost attribution and reusable-capability credit — is a matter of extending the existing schema, not rethinking the architecture.
