---
name: session-logs
description: >
  This skill should be used when the user asks to "log this session",
  "summarise what happened in this session", "record a session summary",
  "document this meeting session", "create a session log",
  "summarise this work session", "record what was done today",
  "produce a session report", "log the outcomes of this session",
  "write up what happened in this call", "document this session's decisions",
  or "create a structured log of this session".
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

# Session Log Skill

## Purpose

Produces a structured, searchable session log from uploaded notes, transcripts,
or session descriptions. Captures what happened, decisions made, action items
assigned, and blockers identified. Intended for work sessions, meetings, calls,
and sprint ceremonies.

## Session Type Reference

| Session type | Key sections to extract |
|-------------|------------------------|
| Work session | What was done, what was blocked, time spent |
| Meeting / call | Attendees, agenda covered, decisions, action items |
| Sprint planning | Stories committed, capacity, risks, dependencies |
| Retrospective | What went well, what to improve, experiments to run |
| Incident review | Timeline, root cause, impact, corrective actions |
| 1:1 | Topics covered, commitments, feedback exchanged |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded (notes, transcript, raw log): call `read_shared_file` on each.
If no files: use the task description as the session content.

If neither provides sufficient content:
```
hold_task({ reason: "No session content provided. Upload meeting notes, a transcript, or describe what happened in the task description." })
```

Determine session type from content (meeting, work session, retrospective, etc.).

Log:
```
log_event({ eventType: "PROGRESS", message: "Session content loaded",
  payload: { sessionType: "[type]", sourceFiles: [N], contentLength: [chars] }})
```

### Step 2 — Produce Session Log

```
# Session Log — [Session title or topic]
**Date:** [date from content or today] | **Type:** [session type]
**Duration:** [if stated] | **Participants:** [if stated or "(not recorded)"]

---

## What Happened
[3–6 bullet points: key activities or topics covered, in chronological order]

## Decisions Made
| # | Decision | Made by | Rationale |
|---|----------|---------|-----------|
| 1 | [decision] | [person/role or "(group)"] | [brief reason] |

*(If no decisions were made: "No decisions recorded.")*

## Action Items
| # | Action | Owner | Due |
|---|--------|-------|-----|
| 1 | [action] | [name/role] | [date or "TBD"] |

*(If no actions: "No action items recorded.")*

## Blockers / Open Questions
| # | Item | Type | Status |
|---|------|------|--------|
| 1 | [blocker or question] | Blocker / Question / Risk | Open / Resolved |

*(If none: "No blockers or open questions.")*

## Notes
[Any additional context, links, references, or observations not captured above]

---

**Log created:** [today's date]
```

For **retrospective** sessions, replace the body with:
```
## What Went Well
- [item]

## What to Improve
- [item]

## Experiments / Actions to Try
| Experiment | Owner | Target |
|-----------|-------|--------|
| [experiment] | [role] | [sprint/date] |
```

For **incident review** sessions:
```
## Incident Summary
**Incident:** [name/ID] | **Severity:** [level] | **Duration:** [time]

## Timeline
| Time | Event |
|------|-------|
| [time] | [event] |

## Root Cause
[Root cause statement]

## Impact
[User/system impact]

## Corrective Actions
| Action | Owner | Due |
|--------|-------|-----|
| [action] | [role] | [date] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Session log produced",
  payload: { sessionType: "[type]", decisionCount: [N], actionItemCount: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent on logging
- `actualQty`: number of action items captured
- `narration`: session type, date, decision count, action item count, blocker count
- `output`: complete session log as markdown

## Review Procedure (REVIEWER)

Check:
1. Session type is correctly identified
2. Action items have an owner and a due date (or explicit "TBD")
3. Decisions include rationale where available
4. No content invented beyond what was in the source material
5. Blockers section is present (even if empty)

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (OPS_V1)

- Never attribute statements to named individuals without evidence in the source.
- If attendees are not stated, record `(not recorded)` — do not guess.
- `actualQty` = number of action items recorded in the log.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
