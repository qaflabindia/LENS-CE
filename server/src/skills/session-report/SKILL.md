---
name: session-report
description: >
  This skill should be used when the user asks to "produce a session report",
  "generate an end-of-session report", "summarise this work session as a report",
  "produce a session outcomes report", "write up the session results",
  "generate a session progress report", "produce an end-of-day report",
  "write a session debrief", "produce a session summary for stakeholders",
  "report on what was achieved this session", "generate a session closeout report",
  or "produce a report of session outcomes and next steps".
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

# Session Report Skill

## Purpose

Produces a structured end-of-session report from uploaded session notes,
task lists, or descriptions of work done. Distinct from `session-logs`
(which records what happened for internal reference); this skill produces a
stakeholder-facing report covering outcomes achieved, time spent, blockers,
and next session priorities.

## Report Audiences

| Audience | Emphasis |
|---------|---------|
| Manager / stakeholder | Outcomes vs plan, blockers that need unblocking, next steps |
| Team | What was done, what changed, open items |
| Client | Deliverables completed, issues raised, next actions |
| Self / personal | Actual vs planned, energy spent vs value delivered |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (notes, task exports, timer logs).
If no files: use task description as the session content.

If neither provides sufficient content:
```
hold_task({ reason: "No session content provided. Describe what was worked on this session, or upload notes, task exports, or a time log." })
```

Extract:
- **Session goal** — what was planned or intended
- **Work done** — what was actually completed
- **Time spent** — hours, task breakdown if available
- **Blockers** — what slowed or stopped progress
- **Outcomes** — what was delivered or decided
- **Audience** — from task description

Log:
```
log_event({ eventType: "PROGRESS", message: "Session content loaded",
  payload: { sessionDate: "[date]", audience: "[audience]", tasksFound: [N] }})
```

### Step 2 — Produce Session Report

```
# Session Report — [Date / Session Title]
**Date:** [YYYY-MM-DD] | **Duration:** [hours or "N/A"]
**Prepared for:** [audience]

---

## Session Goal
[What this session was intended to achieve — 1–2 sentences]

## Outcomes
| Status | Item |
|--------|------|
| ✅ Completed | [deliverable or task] |
| ✅ Completed | [deliverable or task] |
| ⚠️ Partial | [item — what was done and what remains] |
| ❌ Not started | [item — reason] |

**Completion rate:** [N of N planned items] ([%])

---

## Work Done
[Brief narrative of the work completed — 3–6 bullets or short paragraph.
Focus on outcomes, not process.]

## Time Breakdown (if data available)
| Task / Area | Time spent | % of session |
|------------|-----------|-------------|
| [task] | [Xh] | [%] |

---

## Blockers and Issues
| # | Blocker | Impact | Status | Action required |
|---|---------|--------|--------|----------------|
| 1 | [blocker] | HIGH/MEDIUM/LOW | Open / Resolved | [who needs to do what] |

*(If none: "No blockers this session.")*

---

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| [decision] | [brief reason] |

*(If none: "No decisions recorded.")*

---

## Next Session Priorities
| Priority | Item | Owner role | Notes |
|----------|------|-----------|-------|
| 1 | [next action] | [role] | [context] |
| 2 | [next action] | [role] | [context] |

---

## Notes for Stakeholders
[Any additional context a stakeholder needs — risks, dependencies, updates
not captured elsewhere. Omit if nothing relevant.]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Session report produced",
  payload: { completed: [N], partial: [N], notStarted: [N], blockers: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary notes file or 'session-report']", "both", "session report — [date]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent on reporting
- `actualQty`: number of tasks / items reported on
- `narration`: session date, audience, completion rate, blockers, next session priorities
- `output`: complete session report as markdown

## Review Procedure (REVIEWER)

Check:
1. Completion rate is calculated correctly
2. Blockers have an action required — not just a description
3. Next session priorities are ordered and actionable
4. Tone matches the stated audience
5. No content invented beyond what was in the source material

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (OPS_V1)

- Never fabricate task completions or time estimates.
- If session goal was not stated, derive from the work done.
- `actualQty` = number of tasks or items reported on.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
