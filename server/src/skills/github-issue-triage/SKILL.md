---
name: github-issue-triage
description: >
  This skill should be used when the user asks to "triage these GitHub issues",
  "label and prioritize these issues", "triage this issue backlog",
  "assign labels to these GitHub issues", "review and categorize these issues",
  "prioritize this GitHub issue list", "identify duplicates in these issues",
  "triage open GitHub issues", "classify these issues by type and priority",
  "produce an issue triage report", "review this issue export and suggest labels",
  or "sort and prioritize these GitHub issues".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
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

# GitHub Issue Triage Skill

## Purpose

Processes an uploaded GitHub issue export (JSON or CSV) and produces a triage
report: priority assignment, type classification, label recommendations,
duplicate detection, and stale issue identification. Output is a structured
triage grid ready to action in GitHub.

## Triage Priority Framework

| Priority | Criteria | Label |
|----------|---------|-------|
| P0 — Critical | Production broken, data loss, security issue | `priority: critical` |
| P1 — High | Core functionality broken, no workaround | `priority: high` |
| P2 — Medium | Important but has workaround; feature request from key users | `priority: medium` |
| P3 — Low | Nice to have; minimal user impact | `priority: low` |
| Deferred | No action planned; awaiting external dependency | `status: deferred` |
| Close | Duplicate, stale (>90 days no activity), or out of scope | `status: close` |

## Issue Type Labels

| Type | Signal keywords |
|------|----------------|
| `type: bug` | broken, error, crash, exception, wrong, not working, fails |
| `type: feature` | add, support, allow, enable, new, feature request |
| `type: improvement` | improve, enhance, better, optimise, performance, ux |
| `type: docs` | documentation, README, missing docs, unclear |
| `type: chore` | refactor, cleanup, dependency, upgrade, remove deprecated |
| `type: question` | how, why, is it possible, what is the expected |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`. For CSV files, call `validate_file`.

If no files:
```
hold_task({ reason: "No issue export provided. Export GitHub issues (gh issue list --json number,title,body,labels,state,createdAt,comments > issues.json) and upload the file." })
```

Count total issues. Log:
```
log_event({ eventType: "PROGRESS", message: "Issues loaded",
  payload: { totalIssues: [N], openIssues: [N] }})
```

### Step 2 — Triage Each Issue

For each open issue, assign:
- **Priority**: P0–P3, Deferred, or Close
- **Type label**: from the type table
- **Component label**: if determinable from title/body (e.g. `component: auth`, `component: api`)
- **Duplicate of**: issue number if a similar issue exists in the set
- **Stale**: yes if >90 days since last activity and no assigned milestone
- **Action**: keep open / label / close / needs-more-info / escalate

Log at milestones:
```
log_event({ eventType: "PROGRESS", message: "Triage in progress",
  payload: { processed: [N], remaining: [N] }})
```

### Step 3 — Produce Triage Report

```
# GitHub Issue Triage — [Repository]
**Total open issues:** [N] | **Triaged:** [date]

## Priority Summary
| Priority | Count | % |
|----------|-------|---|
| P0 — Critical | [N] | [%] |
| P1 — High | [N] | [%] |
| P2 — Medium | [N] | [%] |
| P3 — Low | [N] | [%] |
| Deferred | [N] | [%] |
| Recommend close | [N] | [%] |

---

## P0 — Critical (immediate action required)
| # | Title | Type | Component | Reason for P0 |
|---|-------|------|-----------|--------------|
| [N] | [title] | [type] | [component] | [why P0] |

## P1 — High
| # | Title | Type | Component | Labels to add |
|---|-------|------|-----------|--------------|
| [N] | [title] | [type] | [component] | [labels] |

## P2 — Medium
| # | Title | Type | Component | Labels to add |
|---|-------|------|-----------|--------------|

## P3 — Low
| # | Title | Type | Labels to add |
|---|-------|------|--------------|

## Recommended for Close
| # | Title | Reason | Action |
|---|-------|--------|--------|
| [N] | [title] | Duplicate of #[N] / Stale / Out of scope | Close / Close as duplicate |

## Potential Duplicates
| Issue A | Issue B | Similarity |
|---------|---------|-----------|
| #[N] [title] | #[N] [title] | [why they appear to be duplicates] |

---

## Triage Observations
- [Any theme: e.g. "12 issues relate to authentication — may warrant a dedicated milestone"]
- [Any component with disproportionate issue volume]
- [Any long-standing P0/P1 with no assignee or milestone]

## Recommended Actions
1. [Specific action — e.g. "Close #123, #145, #167 as duplicates of #98"]
2. [Specific action — e.g. "Create a milestone for auth issues (#23, #45, #67, #89)"]
3. [Specific action]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Triage report produced",
  payload: { p0: [N], p1: [N], recommendClose: [N], duplicates: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[issues file]", "both", "GitHub issue triage — [repository]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues triaged
- `narration`: repository, total issues, P0/P1 count, close recommendations, top observation
- `output`: complete triage report as markdown

## Review Procedure (REVIEWER)

Check:
1. Every open issue has a priority and type assignment
2. P0 assignments are justified — not just large or old issues
3. Duplicate detection is specific — issue numbers are cited
4. Recommended close list has explicit reasons
5. No issues silently dropped — total in report matches source

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never assign P0 to more than 5% of issues unless genuinely warranted.
- Duplicate detection is approximate — note `[Possible duplicate — verify]` where uncertain.
- Never fabricate issue titles or numbers.
- `actualQty` = total open issues processed.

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
