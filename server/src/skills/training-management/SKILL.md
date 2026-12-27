---
name: training-management
description: >
  This skill should be used when the user asks to "process a training task",
  "record training session", "log training completion", "document employee training",
  "capture training attendance", "record training outcomes", "log skill training",
  "process training documentation", "mark training complete", or "close a TRAINING type task".
  This skill is exclusively for LENS tasks of type TRAINING.
version: 1.0.0
domain: training
policy: TRAINING_OPS_V1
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

# Training Management Skill

## Purpose

Governs the documentation and completion tracking for LENS TRAINING-type tasks —
covering session logistics, participant attendance, materials, assessment outcomes,
and completion submission for review.

## Processing Procedure (DOER)

Complete all steps in order. Every training submission must include attendance records
and a completion status per participant.

### Step 1 — Claim the Task

Call `claim_task` immediately. Do not log attendance before claiming.

### Step 2 — Log Session Details

Call `log_event` with training session metadata:
```
log_event({
  eventType: "PROGRESS",
  message: "Training session started",
  payload: {
    trainingTitle: "[from task title/description]",
    topic: "[training topic or module name]",
    dateTime: "[actual session date and time]",
    durationMinutes: [actual duration],
    trainer: "[trainer name or external vendor]",
    venue: "[location or 'virtual/online']",
    targetParticipants: [expected headcount],
    materials: ["[material 1]", "[material 2]"]
  }
})
```

If the training session has not yet occurred, call `hold_task`:
`"Training session has not been conducted yet. Process after the session date."`

### Step 3 — Log Attendance and Completion

Call `log_event` with participant records:
```
log_event({
  eventType: "PROGRESS",
  message: "Attendance recorded",
  payload: {
    attendees: [
      { name: "[name]", employeeId: "[id]", status: "attended", assessmentScore: [0-100 or null] },
      { name: "[name]", employeeId: "[id]", status: "absent", reason: "[reason if known]" },
    ],
    presentCount: [N],
    absentCount: [N],
    completionRate: "[N%]"
  }
})
```

`status` must be one of: `attended`, `absent`, `partial` (left early or joined late).

### Step 4 — Log Assessment Results (if applicable)

If the training included an assessment or test, call `log_event`:
```
log_event({
  eventType: "NOTE",
  message: "Assessment results",
  payload: {
    assessmentType: "[quiz|practical|observation|none]",
    passMark: [threshold score],
    passed: [N],
    failed: [N],
    passRate: "[N%]"
  }
})
```

If there was no formal assessment, log:
```
log_event({ eventType: "NOTE", message: "No formal assessment — awareness session only." })
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: total time spent (session duration + documentation) in hours
- `actualQty`: number of participants who attended (not just registered)
- `narration`: training title, date, topic, trainer, attendee count, absent count, completion rate, assessment outcome if applicable
- `output`: full training record markdown

Format `output` as:
```
# Training Record — [Training Title]
**Date:** [date] | **Duration:** [N] minutes | **Trainer:** [name] | **Venue:** [location]
**Topic:** [topic]

## Attendance
| Employee | ID | Status | Assessment Score |
|----------|----|--------|-----------------|
| [name]   | [id] | attended | [score or N/A] |

**Summary:** [N] attended / [N] absent / Completion Rate: [N%]

## Assessment
[Assessment summary or "No formal assessment"]

## Materials Covered
[List of materials/modules]
```

After submission, notify the user: status is PENDING_REVIEW, reviewer has been notified.

## Review Procedure (REVIEWER)

Check:
1. Session date and duration are recorded
2. Attendance list is present with status for each expected participant
3. Completion rate is consistent with present/absent counts
4. If assessment was conducted — results are logged
5. Actual qty matches the number of attendees (not total registered)

On approval → call `approve_task`.
On rejection → call `reject_task` with specific feedback (e.g., missing attendance list, no completion rate).

## Constraints (TRAINING_OPS_V1)

- Never submit without a participant attendance record.
- `actualQty` = attendees present; absent participants are not counted.
- If completion rate is below 50%, log a warning in `log_event` before submitting.
- Assessment scores, if captured, must be numeric (0–100) or null.
- Training materials list must reflect what was actually covered, not what was planned.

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
