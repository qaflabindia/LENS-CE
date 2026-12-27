---
name: meeting-management
description: >
  This skill should be used when the user asks to "process a meeting task",
  "record meeting minutes", "log meeting notes", "capture action items from a meeting",
  "document meeting outcomes", "record meeting attendance", "produce meeting MOM",
  "minutes of meeting", "capture decisions from a meeting", or "close a MEETING type task".
  This skill is exclusively for LENS tasks of type MEETING.
version: 1.0.0
domain: meetings
policy: MEETING_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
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

# Meeting Management Skill

## Purpose

Governs the documentation lifecycle for LENS MEETING-type tasks — covering
agenda logging, attendance, decisions, action items, and MOM (Minutes of Meeting)
submission for review.

## Processing Procedure (DOER)

Complete all steps in order. Every meeting submission must include a decisions log
and action items list, even if empty.

### Step 1 — Claim the Task

Call `claim_task` immediately. Do not begin documentation before claiming.

### Step 2 — Log Meeting Header

Call `log_event` with meeting metadata:
```
log_event({
  eventType: "PROGRESS",
  message: "Meeting started",
  payload: {
    meetingTitle: "[from task title/description]",
    dateTime: "[actual meeting date and time]",
    durationMinutes: [planned duration],
    attendees: ["[name1]", "[name2]", "..."],
    absentees: ["[name1]", "..."],
    facilitator: "[name]",
    agenda: ["[item 1]", "[item 2]", "..."]
  }
})
```

If the meeting has not yet occurred and you cannot proceed, call `hold_task`:
`"Meeting has not been conducted yet. This task should be processed after the meeting date."`

### Step 3 — Log Discussion Points and Decisions

For each agenda item discussed, call `log_event`:
```
log_event({
  eventType: "NOTE",
  message: "Agenda item: [item title]",
  payload: {
    discussion: "[summary of discussion]",
    decision: "[decision reached, or 'No decision — deferred']",
    decisionOwner: "[name responsible]"
  }
})
```

### Step 4 — Log Action Items

For each action item arising from the meeting, call `log_event`:
```
log_event({
  eventType: "NOTE",
  message: "Action item: [description]",
  payload: {
    owner: "[assignee name]",
    dueDate: "[YYYY-MM-DD]",
    priority: "[high|medium|low]",
    status: "open"
  }
})
```

If there are no action items, log:
```
log_event({ eventType: "NOTE", message: "No action items from this meeting." })
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: total time spent (meeting duration + documentation time) in hours
- `actualQty`: number of attendees present
- `narration`: meeting title, date/time, attendee count, number of decisions taken, number of action items raised
- `output`: full MOM markdown — include header, attendees, agenda, decisions per item, and action items table

Format the `output` as:
```
# Minutes of Meeting — [Meeting Title]
**Date:** [date] | **Duration:** [N] minutes | **Facilitator:** [name]

## Attendees
[comma-separated list]

## Agenda and Decisions
| Item | Discussion Summary | Decision | Owner |
|------|-------------------|----------|-------|
| ...  | ...               | ...      | ...   |

## Action Items
| # | Action | Owner | Due Date | Priority |
|---|--------|-------|----------|----------|
| 1 | ...    | ...   | ...      | ...      |
```

After submission, notify the user: status is PENDING_REVIEW, reviewer has been notified.

## Review Procedure (REVIEWER)

Check:
1. Attendee list is present and plausible
2. Each agenda item has a logged decision or "deferred" note
3. Action items table is present (even if empty)
4. Meeting date/time is recorded
5. MOM output is formatted and complete

On approval → call `approve_task`.
On rejection → call `reject_task` with specific feedback (e.g., missing decisions, no action item owners).

## Constraints (MEETING_OPS_V1)

- Never submit without a decisions log — every agenda item must have a recorded outcome.
- Action items must include owner and due date; do not leave either blank.
- If the meeting was cancelled, call `hold_task` — do not submit a blank MOM.
- `actualQty` = attendees present, not invited.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW', reviewerNotified: boolean }
```
