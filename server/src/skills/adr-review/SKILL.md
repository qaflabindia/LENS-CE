---
name: adr-review
description: >
  This skill should be used when the user asks to "review this ADR",
  "review this Architecture Decision Record", "check this ADR for completeness",
  "audit these ADRs", "review the quality of this architectural decision record",
  "check if this ADR is well-formed", "review this ADR collection",
  "assess the quality of these architecture decision records",
  "review ADRs for consistency", "check this ADR against standards",
  or "audit this set of ADRs".
version: 1.0.0
domain: documents
policy: DOC_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - validate_file
      - generate_report
      - log_event
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# ADR Review Skill

## Purpose

Reviews uploaded ADR files (individual or a collection) for quality, completeness,
consistency, and currency. Produces a structured review with per-ADR findings and
a collection-level health assessment. Supports both single-ADR review and
ADR library audits.

## ADR Quality Checklist

| Check | What good looks like |
|-------|---------------------|
| Clear title | Title names the decision, not just the topic |
| Status set | Status is one of: Proposed / Accepted / Deprecated / Superseded |
| Context grounded | Problem statement describes a real constraint or force |
| Decision is singular | "We will X" — not "We considered X and Y" |
| Consequences honest | Includes negative consequences (trade-offs) |
| Alternatives meaningful | Each alternative is real, not a strawman |
| Supersession chain | Superseded ADRs link to their replacement |
| Dates present | Created date recorded |
| Not stale | Accepted ADRs should still reflect current state if <2 years old |

## ADR Collection Health Signals

| Signal | What to check |
|--------|--------------|
| Coverage gaps | Major tech decisions with no ADR (e.g. database choice, auth approach) |
| Orphaned ADRs | Superseded but replacement ADR not found in collection |
| Stale ADRs | Accepted ADRs older than 2 years without a review note |
| Status drift | ADRs in "Proposed" with no activity indicator |
| Duplicate decisions | Two ADRs covering the same decision area |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded ADR files: `read_shared_file` on each.

If no ADR files:
```
hold_task({ reason: "No ADR files provided. Upload the ADR markdown files (.md) to review." })
```

Determine mode:
- Single ADR → detailed quality review
- Multiple ADRs → individual reviews + collection health assessment

Count ADRs and identify their numbers/titles.

Log:
```
log_event({ eventType: "PROGRESS", message: "ADR files loaded",
  payload: { adrCount: [N], statusBreakdown: { proposed: N, accepted: N, deprecated: N } }})
```

### Step 2 — Review Each ADR

Apply the quality checklist to each ADR. Record pass/fail/partial for each check.

### Step 3 — Produce Review

**Single ADR:**
```
# ADR Review — [ADR number and title]
**Review date:** [today]

## Quality Assessment
| Check | Status | Note |
|-------|--------|------|
| Clear title | ✅ Pass / ⚠️ Partial / ❌ Fail | [detail] |
| Status set | ✅ / ⚠️ / ❌ | [detail] |
| Context grounded | ✅ / ⚠️ / ❌ | [detail] |
| Decision is singular | ✅ / ⚠️ / ❌ | [detail] |
| Consequences honest | ✅ / ⚠️ / ❌ | [detail] |
| Alternatives meaningful | ✅ / ⚠️ / ❌ | [detail] |
| Supersession chain | ✅ / N/A / ❌ | [detail] |
| Dates present | ✅ / ❌ | [detail] |

**Overall quality:** Excellent / Good / Needs improvement / Major gaps

## Issues Found
| # | Issue | Severity | Recommendation |
|---|-------|---------|---------------|
| 1 | [specific issue] | HIGH/MEDIUM/LOW | [how to fix] |

## Strengths
- [What is done well]
```

**ADR Collection:**
```
# ADR Collection Review — [Project]
**ADRs reviewed:** [N] | **Review date:** [today]

## Collection Summary
| Status | Count |
|--------|-------|
| Accepted | [N] |
| Proposed | [N] |
| Deprecated | [N] |
| Superseded | [N] |

## Per-ADR Quality Summary
| ADR | Title | Quality | Key issue |
|-----|-------|---------|-----------|
| ADR-[N] | [title] | ✅ Good / ⚠️ Needs work / ❌ Major gaps | [top issue] |

## Collection Health Issues
| Issue | ADR(s) affected | Recommendation |
|-------|----------------|---------------|
| [issue] | [ADR numbers] | [fix] |

## Coverage Assessment
[Are there major architectural decisions that appear to have no ADR?
Based on the uploaded ADRs, note apparent gaps.]

## Recommended Actions (priority order)
1. [Specific fix — ADR number + what to change]
2. [Next fix]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "ADR review complete",
  payload: { adrsReviewed: [N], issuesFound: [N], coverageGaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary ADR file]", "both", "ADR review — [project]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of ADRs reviewed
- `narration`: ADR count, overall quality distribution, critical issues found, coverage gaps identified
- `output`: complete ADR review as markdown

## Review Procedure (REVIEWER)

Check:
1. Every quality check applied to every ADR
2. Issues are specific — "decision is not singular" not just "needs improvement"
3. Collection health section present for multi-ADR reviews
4. Coverage gaps are based on evidence from the ADR set, not invented
5. Strengths noted — not just critical

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Coverage gaps must be inferred from the ADR content — do not invent architectural areas.
- Quality ratings must be justified in the Note column.
- `actualQty` = number of ADRs reviewed.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
validate_file(filename?: string) → { passed, errorCount, warningCount, checks[], summaryText }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
