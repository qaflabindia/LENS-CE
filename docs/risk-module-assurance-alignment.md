# Risk Module — Control Assurance & Governance Best-Practice Alignment

**Companion to:** `docs/risk-module-lens-adaptation.md` (server, delivered) and `docs/risk-module-ui-design.md` (client design).
**Frames used:** IIA Three Lines Model (2020), ISO 31000:2018 risk management process, COSO-style control effectiveness, standard issue-management practice.

Each row is labeled: **Aligned** (delivered and enforced), **Adopted now** (implemented in this change), or **Roadmap** (documented, prioritized, not yet built).

---

## 1. Three Lines Model

| Line | Best practice | LENS realization | Status |
|---|---|---|---|
| 1st — management owns risk & controls | Control/risk/evidence ownership sits with the people doing the work | `ownerId` on controls, evidence, risks; refresh/remediation/reassessment work dispatched as Missions to owners | **Aligned** |
| 2nd — risk & compliance oversight | A distinct function sets method, appetite, and monitors | Admin (compliance lead) surface: packs, appetite threshold, register, acceptance approval | **Aligned** |
| 3rd — independent assurance | Verification independent of execution, structurally not procedurally | Verifier ≠ owner enforced at dispatch **and** closure; approver ≠ owner on acceptance and risk closure; both attested maker/checker on Fabric | **Aligned (P4)** — a named internal-audit persona (`settings.risk.internalAuditorId`) runs its own independent-audit universe (`GrcControl.auditIntervalDays`, distinct from owner self-attestation's `reviewIntervalDays`), dispatched by its own sweep, equipped via the `grc-internal-audit` skill and the checkpoint-gated `grc_record_control_test` capability |
| External assurance | Scoped, expiring, verifiable access | Examiner seat: engagement-bound, auto-expiring, anchor-verification evidence view | **Aligned** |

## 2. ISO 31000 process

| Clause | Best practice | Status |
|---|---|---|
| Scope, context, criteria | Documented risk criteria and appetite | **Adopted (R1)** — appetite resolves per risk category: `settings.risk.appetite = { default, statement?, categories: { [category]: { threshold, statement? } } }`; the legacy flat threshold stays honored. Assessment, acceptance, and recompute all judge against the category threshold |
| Risk identification | Register with ownership and category | **Aligned** |
| Risk analysis | Versioned, comparable method | **Aligned** — 5×5, `methodVersion` stamped per assessment |
| Risk evaluation | Compare against criteria; breach is explicit | **Aligned** — `appetiteBreach`, strictly-above semantics |
| **Risk treatment** | Four options: modify/mitigate, retain/accept, share/transfer, avoid — never accept-only | **Adopted now** — `GrcRiskTreatment` (MITIGATE / ACCEPT / TRANSFER / AVOID); MITIGATE moves the risk under treatment; ACCEPT only via the governed accept path; AVOID realized closes via the maker-checker close path (`RISK_TREATMENT_CLOSED` attested) |
| Monitoring & review | Periodic review; **acceptance is never permanent** | **Adopted now** — acceptance carries `acceptedUntil` (default 365d, configurable per acceptance); the sweep returns expired acceptances to ASSESSED and dispatches re-review. Cadence reviews already delivered (P4) |
| Recording & reporting | Auditable trail of every decision | **Aligned** — append-only assessment history, hash-chained Fabric receipts, maker/checker identities |
| Communication & consultation | Decisions reach the accountable parties | **Aligned** — exhausted anchor budgets alert every Hub Admin (`[GRC_ANCHOR_FAILED]`, adaptation §7b) *and* give them something to do about it: `POST /api/grc/anchor/:model/:id/retry` (P2) replays the exact queued receipt with a fresh attempt budget; surfaced as a "Retry" action on the finding/risk-assessment ledger badge once `anchorState` reads FAILED |

## 3. Control assurance (COSO-style effectiveness)

| Best practice | Status |
|---|---|
| Distinguish **design effectiveness** (would the control work as designed?) from **operating effectiveness** (did it operate over the period?) | **Adopted (R2)** — `GrcControlTest` (TOD/TOE, period, tester, sampling note, rationale, result) attested `CONTROL_TESTED` on the ledger. Status precedence extended: an ineffective latest test of either type fails the control regardless of evidence freshness. Tester independence enforced (tester ≠ control owner). Reviewer role records tests — the natural 2nd/3rd-line seat |
| **TOD staleness policy** (P2 decision) | **Decided — no expiry on a passing design test.** `controlAssurance()` derives the INDEPENDENTLY_TESTED / TEST_STALE / SELF_ATTESTED ladder from the latest **operating** test only; a passing TOD never ages it up that ladder, and an ineffective TOD fails the control with no time limit on that failure either. Rationale: TOE (`did it operate this period?`) is inherently period-bound and must be re-demonstrated on a cadence — that's what the 365-day `TEST_VALIDITY_DAYS` window enforces. TOD (`would it work as designed?`) is a conclusion about the control's design, which doesn't decay with the calendar — it's invalidated by a design *change*, not by time passing, and LENS has no control-design-change event to key an expiry off in v1. Applying a calendar expiry to TOD would either be meaningless (nothing changed, re-attesting the same design tells you nothing new) or wrong (it wouldn't catch the actual trigger, a real design change, any better than no expiry does). Procedural mitigant: a design change is expected to prompt a new TOD by process, same as it would in any manual control-testing program |
| Assurance levels: self-assessment < management testing < independent testing | **Adopted (R3)** — controls carry a derived `assurance` state (`INDEPENDENTLY_TESTED` within the 365-day TOE window / `TEST_STALE` / `SELF_ATTESTED`), and coverage now carries the axis per requirement: each covered requirement reports the best assurance among its covering full mappings, with a `coveredIndependentlyTested` summary count — "covered" and "covered-and-tested" are distinct numbers |
| Control self-assessment / attestation campaigns | **Adopted (R4)** — controls with `reviewIntervalDays` get periodic owner-attestation Missions dispatched by the sweep (`CONTROL_ATTESTATION` dispatch subject, deduped per cycle) |
| Assurance mapping (who assures what, no double-counting) | **Adopted (P4)** — `GrcReportService.assuranceMap(orgId)` (`GET /api/grc/report/assurance-map`, rendered in the PDF export) shows, per control, the last test's provider classified as Internal Audit (the named auditor) / Independent (ad hoc) / Owner, with tester identity, role, type, result, and date — the three-provider distinction is real now that an internal-audit persona exists alongside owner self-attestation and ad-hoc Reviewer testing |
| Continuous control monitoring | **Aligned** — runtime-signal auto-evidence is exactly this for platform-native controls; freshness lifecycle covers the rest |

## 4. Issue management

| Best practice | Status |
|---|---|
| **Root cause captured**, not just symptom | **Adopted now** — `rootCause` on findings (optional at creation, expected before closure; UI should nudge) |
| **Severity-graded remediation SLAs** | **Adopted now** — default due dates HIGH 30d / MEDIUM 60d / LOW 90d (`REMEDIATION_SLA_DAYS`); explicit due date overrides; HIGH remediations dispatch at HIGH Mission priority |
| Aging & escalation | **Adopted** — overdue Mission escalation rides existing task rails; the posture pack (R7) reports `overdueRemediations` against the SLA clock |
| Independent verification of closure | **Aligned** — R7 invariant, attested |
| Recurrence linkage (repeat findings on a control) | **Partial** — the control detail lists historic findings; a "repeat finding" flag is Roadmap |

## 5. Governance

| Best practice | Status |
|---|---|
| Segregation of duties on every governance-terminal action | **Aligned** — dispatch, closure, acceptance, risk closure all maker-checker, on-chain |
| **Time-bound, justified acceptance** | **Adopted now** — expiry + mandatory waiver above appetite (P4) |
| Delegation of authority (who may accept at which residual band) | **Adopted (R6)** — `settings.risk.sovereignAcceptanceAbove`: residuals strictly above the band require Sovereign Admin acceptance; unset means any Admin ≠ owner |
| Committee/board reporting | **Adopted (R7)** — `GET /api/grc/report` posture pack: coverage per framework (incl. independently-tested counts), controls by status and assurance, register by band, above-appetite list, acceptances in force with expiry flags, findings by severity with overdue remediations, evidence freshness — every number reconciles to a list |
| Method governance | **Aligned** — `methodVersion` per assessment; method changes never silently rescale history |

## 6. Adopted-now summary (this change)

- `GrcRiskTreatment` enum + `treatment` on risks; `POST /risks/:id/treatment` (MITIGATE/TRANSFER/AVOID; ACCEPT reserved for the accept path).
- Time-bound acceptance: `acceptedUntil` (default 365d, `acceptUntilDays` per acceptance); sweep expiry → ASSESSED → re-review Mission.
- Risk closure path: `POST /risks/:id/close`, maker-checker (closer ≠ owner), rationale required, `RISK_TREATMENT_CLOSED` attested against an append-only closure row.
- `rootCause` on findings.
- Severity-graded remediation SLAs with priority mapping.

## 7. Roadmap status

**All items R1–R7 are adopted at v1 scope** (R5 covered via R3+R7). **P4 delivered all three previously-residual items**: PDF export of the posture pack (`GrcReportPdfService`, pdfkit — deliberately not a headless-browser dependency, `GET /api/grc/report/pdf`), the formal internal-audit persona with its own assurance universe (§1 above), and the multi-provider assurance map (§3 above) — the precondition the map was waiting on ("if multiple assurance functions arrive") is now true by construction. Verified end-to-end against a live database in `src/risk/__integration__/grc-internal-audit.integration.test.ts`, including a real, byte-verified PDF render for both a populated and an empty Hub.

**P2 closed the two items left from the original open-items triage**: the anchor-retry action (§5 above) — an admin can now act on a `[GRC_ANCHOR_FAILED]` alert instead of only being told about it, verified against live Redis + BullMQ + Postgres in `src/risk/__integration__/grc-anchor-retry.integration.test.ts` (a real job failure, exhausted at a genuine `attempts: 1` budget, retried, and re-anchored — no mocked queue) — and the TOD-staleness policy question, closed as a documented decision with no code change (§3 above).

**P3 closed two of its three "low-risk hardening" items, left the third correctly unresolved**:
- `hashCanonical`'s shallow sort turned out to be a real latent bug, not just hardening: `JSON.stringify(payload, Object.keys(payload).sort())` applies its key allowlist at *every* nesting level, not just the top one — a nested object's own keys are never in that top-level list, so they silently serialize as `{}`. The runtime-signal evidence payload's `byRiskLevel` breakdown (`grc-runtime-evidence.service.ts`) is exactly this shape: two genuinely different execution-policy postures with the same counts would have hashed identically, and the actual distribution never influenced the hash at all. Fixed with a real recursive key sort (`sortKeysDeep`); byte-identical output for every existing flat payload (verified — every previously-stored `payloadHash`/`dltTxId` stays valid), only nested payloads change, and they change from *wrong* to *correct*. Two regression tests lock this in.
- PBC request threads: real, per the G9 update in `docs/risk-module-ui-design.md`.
- Activity feed provenance (`AuditLog` lacking `orgId`) is **still open, correctly** — it's a platform-level schema decision outside this module's boundary (adaptation plan §4/§7a), not something P3 can or should resolve by reaching into `AuditLog` from `server/src/risk/`. No action taken; still tracked as a platform question.

No residual items remain on this roadmap that are actually this module's to close.
