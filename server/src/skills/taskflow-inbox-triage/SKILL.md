---
name: taskflow-inbox-triage
description: >
  This skill should be used when the user asks to "triage my inbox",
  "process these requests into tasks", "sort this backlog", "prioritize these items",
  "turn my email list into tasks", "triage these support tickets",
  "sort through these items and create a task list", "process my task backlog",
  "categorize and prioritize these requests", "help me triage this queue",
  "organize this list into actionable tasks", "triage and assign these items",
  or "convert this inbox into a structured task plan".
version: 1.0.0
domain: operations
policy: OPS_V1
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

# Inbox Triage Skill

## Purpose

Processes an unordered collection of requests, emails, tickets, or backlog items
and converts them into a structured, prioritized task list. Applies consistent
categorization and urgency scoring. Designed for inbox zero, support queue triage,
and backlog grooming.

## Input Format Reference

| Input type | What to upload |
|-----------|---------------|
| Email inbox export | `.mbox`, `.txt`, or `.csv` export |
| Support tickets | CSV export from helpdesk tool |
| Backlog / issue list | CSV, JSON, or plain text list |
| Meeting action items | Notes as `.txt` or `.md` |
| Mixed / paste | Task description or plain text content |

## Triage Priority Framework

| Priority | Criteria | Target action within |
|----------|---------|---------------------|
| P1 — Do now | Blocking, SLA breach risk, or high-stakes decision needed | Today |
| P2 — Do next | Important, no blocker, scheduled this week | This week |
| P3 — Schedule | Useful, not urgent | This sprint / next week |
| P4 — Delegate | Someone else should own this | Assign and close |
| P5 — Defer / discard | Low value or already resolved | Archive or close |

## Category Labels

Assign exactly one category per item:

| Category | Use when |
|----------|---------|
| ACTION | Requires work output (writing, building, deciding) |
| DECISION | Requires a decision — no output until decided |
| WAITING | Blocked on someone else — no action until unblocked |
| INFO | No action needed — informational only |
| FOLLOW-UP | Needs a response or check-in |
| DELEGATE | Should be assigned to someone else |
| ARCHIVE | No action needed, can be closed |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded: call `read_shared_file` on each.
For structured files (CSV), also call `validate_file`.

If no files and no content in task description:
```
hold_task({ reason: "No inbox items provided. Upload an email export, ticket list, or paste the items into the task description." })
```

Count total items. Log:
```
log_event({ eventType: "PROGRESS", message: "Inbox items loaded",
  payload: { totalItems: [N], sources: ["[file or description]"] }})
```

### Step 2 — Triage Each Item

For each item, assign:
- `priority`: P1–P5
- `category`: from the category table
- `owner_role`: who should handle this (if determinable)
- `action`: the specific next action in ≤10 words
- `due`: today / this week / this sprint / TBD

Log progress at milestones (every 20 items if large batch):
```
log_event({ eventType: "PROGRESS", message: "Triage in progress",
  payload: { processed: [N], remaining: [N] }})
```

### Step 3 — Produce Triage Output

```
# Inbox Triage — [Source / Date]
**Total items:** [N] | **Triaged:** [date]

## Priority Summary
| Priority | Count | % |
|----------|-------|---|
| P1 — Do now | [N] | [%] |
| P2 — Do next | [N] | [%] |
| P3 — Schedule | [N] | [%] |
| P4 — Delegate | [N] | [%] |
| P5 — Defer/discard | [N] | [%] |

## P1 — Do Now (action required today)
| # | Item | Category | Action | Owner role |
|---|------|---------|--------|-----------|
| 1 | [item title] | ACTION | [next action] | [role] |

## P2 — Do Next (this week)
| # | Item | Category | Action | Owner role |
|---|------|---------|--------|-----------|

## P3 — Schedule (this sprint)
| # | Item | Category | Action | Owner role |
|---|------|---------|--------|-----------|

## P4 — Delegate
| # | Item | Category | Delegate to | Note |
|---|------|---------|------------|------|

## P5 — Defer or Discard
| # | Item | Reason |
|---|------|--------|

---

## Patterns Observed
- [Any recurring theme across items, e.g. "8 items relate to billing queries"]
- [Any systemic issue suggested by the volume of a particular type]

## Recommendations
- [1–3 process or prioritization recommendations based on the triage]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Triage complete",
  payload: { p1Count: [N], p2Count: [N], delegateCount: [N], discardCount: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[source file or 'inbox-triage']", "both", "inbox triage — [source]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total items triaged
- `narration`: source type, total items, P1 count, P2 count, key patterns observed
- `output`: complete triage report as markdown

## Review Procedure (REVIEWER)

Check:
1. Every item has a priority, category, and action
2. P1 items are genuinely urgent — not just large or complex
3. Patterns section identifies systemic themes if volume warrants it
4. No items silently dropped — the total in the report matches the source
5. ACTION and DECISION items have a clear next action stated

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (OPS_V1)

- Never assign tasks to named individuals — use role labels only.
- If an item's intent is genuinely ambiguous, assign INFO and note the ambiguity.
- P1 should represent at most 20% of items — flag if higher.
- `actualQty` = total items processed from the inbox.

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
