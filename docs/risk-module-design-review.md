# Risk Module — Design Review

**Reviewed artifacts:** `01 PRD (Keystone compliance platform)`, `02 Architecture & Data Model`, `03 MVP Scope & Roadmap`, `00 Keystone prototype (React)` — all v0.1, July 2026.
**Review basis:** LENS codebase as of `main` (Express + Prisma + React/Vite/Tailwind, Fabric-anchored audit trail, EAR module plan in `docs/ear-module-plan.md`).
**Status:** Review only — no code changed.

---

## 1. Verdict

The Keystone design is a **well-reasoned compliance/GRC product design** — the control↔requirement mapping engine, evidence lifecycle, findings/CAPA closure rules, and "workflow before automation" sequencing are all sound and internally consistent. As a standalone product spec it is above average for a v0.1.

But as **the design of LENS's Risk Module** it has two structural problems:

1. **The risk register — the thing the module is named for — is the least designed part of all four documents.** It appears only as a P1 one-liner ("likelihood × impact, treatment, control linkage") and is explicitly *out* of MVP. If this module ships per these docs, LENS gets a compliance module and no risk module.
2. **The architecture document designs a separate product, not a LENS module.** It specifies NestJS + Next.js + Auth0/WorkOS + Postgres RLS — a parallel stack to what LENS already runs — and rebuilds at least five subsystems LENS already has (tasks, audit log, tamper-evidence, notifications, maker-checker verification), several of them *weaker* than the LENS equivalent.

Recommendation in one line: **keep the domain model, discard the platform architecture, and actually design the risk register** — build it as a LENS module following the isolation pattern already established by `docs/ear-module-plan.md`.

---

## 2. What the design gets right (keep these)

| Strength | Why it matters |
|---|---|
| `control_requirement_map` as the heart of the product, with mapping strength (full/partial) | This is the genuine moat: one control satisfying many frameworks is the compounding value. The "add framework #2, most requirements pre-covered" demo moment falls straight out of the data model. |
| Frameworks as **versioned content packs** (YAML + validator), immutable once published, activations pin a version | Content-as-data means new frameworks ship without deploys. Explicit remap-review on version upgrade closes the nastiest edge case (requirements silently unmapping). |
| Evidence freshness as a first-class lifecycle (`fresh / expiring ≤30d / expired`, derived from `collected_at + refresh_interval`) | Turns "audit prep fire drill" into a continuously observable state. The T-30/T-7 reminder contract is crisp and testable. |
| CAPA closure rule enforced in the domain layer: all tasks done + verifier sign-off, **verifier ≠ owner** | Segregation of duties as a hard invariant, not a convention. |
| Sequencing logic: system of record before connectors | Correct read of the market and of build risk. Connector cap (5) and "SDK once, plugins after" is the right hedge. |
| Auditor-guest as a scoped role with free seats, auditor UX first-class | The auditor is the adoption gatekeeper; the design treats them as a user, not an intruder. |
| Explicit non-goals and open questions in the PRD | The open-questions list is honest and the two blocking ones are correctly flagged as blocking. |

None of §2 should be lost in the re-platforming argued below.

---

## 3. Headline finding — the Risk Module has no risk design

Everything specified in detail is *compliance*: frameworks, controls, evidence, policies, audits, findings. Risk appears exactly three times:

- ERD: `Risk (register; links to Controls) [P1]`
- PRD P1: "Risk register (likelihood × impact, treatment, control linkage)"
- Roadmap Phase 2: "Risk register linked to controls"

Missing entirely, and needed before this can be called a risk module design:

1. **Risk data model.** No `Risk` entity fields, no assessment history, no treatment plan entity, no acceptance/waiver record, no review cadence. Compare: `control`, `evidence`, `finding` all get field-level specs.
2. **Methodology decision.** Qualitative 5×5 matrix vs. semi-quantitative scoring vs. FAIR-style quantitative — never discussed. This is the module's equivalent of the pack schema decision and it shapes every screen.
3. **Inherent vs. residual risk.** The control linkage is the whole point ("links to Controls"), but the semantics are unstated: does a mapped operating control *reduce* the scored risk (residual = f(inherent, control effectiveness))? If yes, the risk score becomes a *derived* value that must recompute when control status flips — exactly the same event-driven recompute problem as framework coverage, and it should be designed with it, not bolted on in Phase 2.
4. **Risk appetite / tolerance.** Nothing at org level to judge a score against; "High" is meaningless without a threshold that triggers treatment or acceptance-with-sign-off.
5. **Risk ↔ finding ↔ requirement traversal.** A finding on a control should be visible from every risk that control mitigates. The ERD supports the join path but no requirement or screen exercises it.
6. **The LENS-native opportunity (see §5.6):** LENS already *produces* live risk signals from agent runtime — none are connected.

**Decision needed:** either rename this the Compliance Module and schedule a real Risk design, or pull a minimal risk register (entity + scoring method + control linkage semantics + appetite threshold) into P0 of this design. Recommended: the latter — the register is small once the control library exists, and "risk module without risks" is a credibility problem with exactly the GRC buyers being targeted.

---

## 4. Platform-fit findings — this is a product spec, not a module spec

The architecture doc's choices are reasonable *for a greenfield startup*. LENS is not greenfield. Verified stack facts:

| Keystone doc says | LENS actually has | Consequence |
|---|---|---|
| NestJS modular monolith | Express + controllers/services (`server/src/`) | Rewrite target or foreign sub-app. Neither acceptable; follow LENS conventions. |
| Next.js web app | React 18 + Vite + Tailwind (`client/`) | Same. |
| Auth0/WorkOS managed IdP | LENS auth + RBAC + `LensUser` already in place | Auditor-guest = a new LENS role with engagement scoping, not a new IdP. |
| Redis cache/queues + BullMQ workers | **Already present** (`bullmq`, `ioredis` in `server/package.json`) | Freshness scans and reminder digests are new BullMQ jobs, zero new infra. Only doc choice that maps 1:1. |
| Postgres + RLS on `org_id` | Prisma app-layer `orgId` scoping; **no RLS today** (whitepaper lists RLS as future hardening) | Don't let the module assume a tenancy mechanism the platform doesn't have. Either LENS adopts RLS platform-wide first (a platform decision, not a module one) or the module ships on app-layer scoping like everything else. A module-private RLS regime would be a split-brain tenancy model. |
| Append-only `activity_log`, hash-chaining "later", nightly S3 export | `AuditLog` with `merkleLeaf` + `AuditAnchor` (Merkle root + Fabric `txHash`) + `AgenticLedgerService` + Go chaincode | **LENS's existing trail is strictly stronger than the proposed one.** Building Keystone's activity_log alongside it would create two audit trails of different integrity grades in one product — an auditor will ask why. Reuse `AuditLog`/ledger anchoring; the doc's own open question ("do we hash-chain?") is already answered in this codebase. |
| Own `Task` entity, reminders, "My work" queue | `Task` model + queues + heartbeats + notification rails + APNs push | Remediation/evidence tasks should *be* LENS tasks (or carry a by-value `taskId` join per the EAR `EarDispatch` pattern), not a parallel task system with parallel reminders. |
| Finding closure: verifier ≠ owner, sign-off | DOER↔REVIEWER maker-checker + Audit Queue, ledger-verified quorum on high-risk paths | The CAPA verification flow is a *specialization* of machinery LENS already enforces structurally. Route verification through the Audit Queue; don't re-implement segregation of duties. |
| Webhooks out, email/in-app notifications | Five existing notification rails (socket, AgentEvent, supervision stream, NotificationService + push, durable trail) — catalogued in `ear-module-plan.md` §10 | Same one-way consume pattern EAR uses; a thin severity-mapping adapter, no new engine. |

**S3 evidence storage** is the one genuinely new infrastructure need (LENS has no evidence-artifact object store with versioning). The signed-URL, SSE-KMS, per-tenant-prefix design is good. One caution: **object-lock *compliance mode* is irrevocable** — not even root can delete before retention expires. A mis-submitted artifact (wrong customer's data attached to an audit request) becomes undeletable, which is itself a data-protection incident. Use governance mode + explicit legal-hold escalation unless a regulator mandates compliance mode; the doc should state the retention period either way.

**Naming collisions to resolve before any schema work** (the EAR plan already claims part of this namespace):

- `EarPolicy.category = RISK` (judged GRC statements) vs. Keystone `Policy` (versioned documents with approvals) vs. Keystone `Risk` (register entry). Three different concepts, two of them wanting the same words. The EAR plan's convention answers this: prefix the module's models (`Grc`- or `Risk`-), `@@map` snake_case, additive migration only, zero columns on existing tables.
- Keystone "Audit" (external engagement) vs. LENS "Audit Queue" (internal review) vs. `AuditLog`. The prototype's "Audit room" label is actually a helpful disambiguator — keep engagement vocabulary visibly distinct from Audit Queue vocabulary.

**Also:** `AuditLog` today has no `orgId` column (only `AuditAnchor` does). If the module reuses it as the activity trail with per-tenant CSV export (PRD R10), org attribution of log rows needs solving at the platform level first — by-value org tagging in the payload or a schema addition. Flagging as an open platform question, not a module defect.

---

## 5. Design-internal findings (independent of LENS fit)

### 5.1 Coverage math vs. the reconciliation promise — latent contradiction
R9's acceptance criterion is "numbers reconcile **exactly** with underlying lists," and the launch bar repeats "readiness numbers reconcile with lists 100%." But coverage counts partial mappings "fractionally, **configurable**." A fractional, org-configurable weight cannot reconcile *exactly* against a list of discrete requirements — 71.4% of what list? Pick one: (a) coverage = requirements with ≥1 *full* mapping, partials shown as a separate "partially covered" count (recommended — auditable, list-reconcilable), or (b) fractional score clearly labeled an *index*, with the reconciliation promise scoped to the discrete counts. As written, R3, R9, and the launch criteria cannot all be true.

### 5.2 `control.status` derivation is underspecified
Status is "derived from evidence freshness + open findings + check results, cached and recomputed." The precedence rules are never stated: does one expired evidence item flip `operating → needs_evidence`? Does any open High finding force `failing`, or only findings in certain states? Does a closed finding restore prior status or require fresh evidence? This is the invariant every dashboard number sits on — it needs an explicit state table with event → transition rules, same rigor as the CAPA closure rule. (The prototype's demo data quietly embodies *some* rule — CTL-009 has expired evidence and shows `needs-evidence`, CTL-005 has an open finding and shows `failing` — but a prototype is not a spec.)

### 5.3 "Overall readiness %" sums requirements across frameworks
The prototype's headline number is `Σ covered / Σ total` across all active frameworks (54+71+41 / 61+93+54 = 80%). That weights ISO (93 reqs) 1.7× SOC 2 and double-counts shared posture through every framework that references it. Fine as a demo flourish; as a shipped executive metric it will mislead. Show per-framework readiness only, or an explicit min ("weakest framework") — executives act on the headline number.

### 5.4 Blocking open questions are still open
Two PRD open questions are marked *blocking* and the roadmap schedules the work they block anyway: the auditor identity model (one account across client tenants vs. per-engagement — blocks R8 and the whole auditor-guest security design; cross-tenant auditor identity is also precisely the kind of tenancy exception §4's RLS/app-scoping decision must know about) and activation opinionatedness (auto-create vs. propose-and-confirm — blocks the onboarding "wow" flow). Both need decisions before Phase 1 starts, not during.

### 5.5 Evidence reuse across audits/frameworks is unmodeled
`Submission ── Evidence` ties evidence to one audit request; `EvidenceLink` ties it to controls. What's missing is the flow the pitch depends on: the same evidence artifact serving SOC 2 REQ-024 *and* an ISO request *and* staying attached to CTL-003 — with WORM applying once *any* audit touches it, and freshness expiry not silently invalidating an already-accepted submission (accepted submissions should snapshot the artifact version; S3 versioning enables this but nothing in the doc pins `Submission` to an object version).

### 5.6 The design ignores what makes LENS distinctive
LENS already produces machine-generated risk/compliance signals: `RuntimeRiskLevel` on execution policy profiles, `AgenticPersonaIncident`, runtime violations, trust snapshots, and a Fabric-anchored reasoning/action trail. Keystone's Phase 2 "connectors" vision (checks → auto-evidence → status flips) describes *exactly* this loop — and for agent-governance evidence, LENS's ledger is already the collector. A LENS Risk Module that treats agent-runtime signals as first-class risk indicators and ledger anchors as auto-evidence would be differentiated on day one, in a way Vanta/Drata (the doc's own named incumbents) cannot copy. None of the four documents mention it.

---

## 6. Prototype (UI) findings

The prototype is effective as a concept demo — the information architecture (Overview / Frameworks / Controls / Evidence / Findings / Audit room) is right, and the cross-linking (requirement → control → evidence → finding) demonstrates the data model well. But it does not comply with the LENS design language (CLAUDE.md §5) and cannot be lifted as-is:

- Light slate/teal theme with hard-coded Tailwind color values throughout vs. LENS dark `#030612`, `glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30`.
- `rounded-lg`/`rounded-full` buttons vs. required `rounded-xl`; sidebar nav `font-medium` vs. required `font-semibold text-sm`.
- Vocabulary: fine on "Deployed"-class terms (doesn't use them), but any LENS build must keep engagement-room labels clearly distinct from "Audit Queue" (§4).
- Two small behavior/spec gaps worth noting for the real build: task checkboxes toggle freely with no verifier gate (the closure rule the footer itself advertises), and the six-item bottom nav at 10px labels will fail mobile accessibility.

Treat the prototype as an IA reference, not a component source.

---

## 7. Recommendations (priority order)

1. **Rescope the name or the content.** Add a minimal-but-real risk register design to P0 (entity, scoring method, inherent/residual semantics, appetite threshold, control-linkage recompute) — or rename this the Compliance Module. (§3)
2. **Re-platform as a LENS module.** Follow the EAR plan's proven pattern: prefixed additive Prisma models, one-way imports (module consumes LENS public services; LENS never imports the module), feature flag `org.settings.risk.enabled`, notification-rail adapter, ledger anchoring for state transitions. Discard the NestJS/Next.js/Auth0 stack pages entirely. (§4)
3. **Reuse, don't rebuild:** LENS `Task` (by-value join per `EarDispatch` pattern), `AuditLog` + Fabric anchoring as the activity trail, Audit Queue as the CAPA verifier route, existing BullMQ for freshness/reminder jobs. New infrastructure = S3 evidence store only — and choose governance-mode object lock with a stated retention period. (§4)
4. **Resolve the two blocking open questions** (auditor identity model, activation opinionatedness) before Phase 1. (§5.4)
5. **Fix the spec contradictions:** define coverage math to honor the reconciliation promise (§5.1); write the `control.status` derivation state table (§5.2); pin submissions to evidence object versions (§5.5); replace the cross-framework readiness sum (§5.3).
6. **Design the LENS-native evidence loop** — agent-runtime signals and ledger anchors as auto-evidence/risk indicators — as the module's differentiator, even if implementation lands in P1. (§5.6)
7. **Rebuild the prototype's IA in the LENS design system**; keep the navigation structure and cross-linking, replace the visual layer. (§6)
