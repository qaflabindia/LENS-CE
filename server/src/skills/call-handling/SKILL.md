---
name: call-handling
description: >
  This skill should be used when the user asks to "process a call task",
  "log call outcome", "record call disposition", "document customer call",
  "handle outbound call task", "log inbound call", "record call notes",
  "capture call details", or "close a CALL type task".
  This skill is exclusively for LENS tasks of type CALL.
version: 1.0.0
domain: calls
policy: CALL_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - log_event
      - hold_task
      - heartbeat
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Call Handling Skill

## Purpose

Governs the end-to-end documentation of LENS CALL-type tasks — covering pre-call
preparation, in-call notes, disposition recording, and post-call follow-up logging.

## Processing Procedure (DOER)

Complete all steps in order. Every call must produce a disposition log entry before submission.

### Step 1 — Claim the Task

Call `claim_task` immediately. Do not log or document anything before claiming.

### Step 2 — Log Pre-Call Preparation

Call `log_event` with preparation notes:
```
log_event({
  eventType: "PROGRESS",
  message: "Pre-call prep complete",
  payload: {
    callType: "[inbound|outbound]",
    customer: "[name/account from task description]",
    purpose: "[purpose from task description]",
    preparationNotes: "[any reference material reviewed]"
  }
})
```

### Step 3 — Conduct and Document the Call

After the call is complete, log the outcome:
```
log_event({
  eventType: "PROGRESS",
  message: "Call completed",
  payload: {
    disposition: "[connected|no-answer|voicemail|callback-scheduled|escalated]",
    durationMinutes: [actual call duration],
    summary: "[brief summary of what was discussed]",
    customerSentiment: "[positive|neutral|negative|not-assessed]",
    followUpRequired: [true|false],
    followUpDue: "[date if follow-up required, else null]"
  }
})
```

**If the call could not be completed** (wrong number, customer unreachable after 3 attempts):
- Call `hold_task` with reason: `"Call unreachable — [detail]. Manager must provide updated contact or cancel task."`
- Do not submit.

### Step 4 — Log Follow-Up Actions (if any)

If `followUpRequired: true`, log each action item:
```
log_event({
  eventType: "NOTE",
  message: "Follow-up action: [description]",
  payload: { dueDate: "[date]", owner: "[doer name or system]" }
})
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: total time spent (prep + call duration + post-call documentation) in hours
- `actualQty`: number of calls handled (typically 1, may be more for batch call tasks)
- `narration`: customer name/account, call type, disposition, duration in minutes, outcome summary, and follow-up status
- `output`: optional — paste the full call notes if the task requires a written record

After submission, notify the user: status is PENDING_REVIEW, reviewer has been notified.

## Review Procedure (REVIEWER)

Check:
1. Disposition is logged (connected / no-answer / voicemail / escalated)
2. Call duration is recorded and plausible
3. If follow-up required — follow-up action item is logged with due date
4. If unreachable — hold_task was called, not submit_task
5. Actual hours are consistent with reported call duration

On approval → call `approve_task`.
On rejection → call `reject_task` with specific feedback (e.g., missing disposition, incorrect duration).

## Constraints (CALL_OPS_V1)

- Never submit a call task without a logged disposition.
- Disposition must be one of: `connected`, `no-answer`, `voicemail`, `callback-scheduled`, `escalated`.
- If the call is unreachable after 3 attempts — hold the task, never submit with a fabricated disposition.
- `actualQty` must reflect actual calls handled, not the number scheduled.
- Call duration must be logged in minutes in the event payload.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

heartbeat(message?: string, progressPct?: number)
  → { ok: boolean }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW', reviewerNotified: boolean }
```
