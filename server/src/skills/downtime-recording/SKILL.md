---
name: downtime-recording
description: >
  This skill should be used when the user asks to "record downtime",
  "log machine downtime", "document process interruption", "record outage",
  "log system downtime", "capture downtime incident", "document equipment failure",
  "record production stoppage", "log unplanned downtime", "process a downtime task",
  or "close a DOWNTIME type task".
  This skill is exclusively for LENS tasks of type DOWNTIME.
version: 1.0.0
domain: downtime
policy: DOWNTIME_OPS_V1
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

# Downtime Recording Skill

## Purpose

Governs the incident documentation lifecycle for LENS DOWNTIME-type tasks —
covering incident capture, root cause analysis (RCA), resolution recording,
and impact assessment for machine, system, or process downtime events.

## Processing Procedure (DOER)

Complete all steps in order. Every downtime submission must include a root cause
and resolution status, even if the root cause is "under investigation".

### Step 1 — Claim the Task

Call `claim_task` immediately. Do not log the incident before claiming.

### Step 2 — Log Incident Details

Call `log_event` with the downtime incident record:
```
log_event({
  eventType: "PROGRESS",
  message: "Downtime incident recorded",
  payload: {
    incidentType: "[machine|system|process|utility|other]",
    asset: "[machine name, system name, or process name]",
    assetId: "[asset ID or tag number if available]",
    location: "[location or department]",
    startDateTime: "[ISO timestamp or 'YYYY-MM-DD HH:MM']",
    endDateTime: "[ISO timestamp or 'in progress']",
    durationMinutes: [actual or estimated, null if ongoing],
    reportedBy: "[name of person who reported]",
    initialDescription: "[brief description of what failed]"
  }
})
```

**If the incident is still ongoing** (endDateTime = 'in progress'):
- Record what is known so far.
- Call `hold_task` with reason: `"Downtime still in progress as of [timestamp]. Reopen when incident is resolved."`
- Do not submit until resolved.

### Step 3 — Log Root Cause Analysis

Call `log_event` with the RCA:
```
log_event({
  eventType: "NOTE",
  message: "Root cause analysis",
  payload: {
    immediateRootCause: "[direct cause of the downtime]",
    contributingFactors: ["[factor 1]", "[factor 2]"],
    rcaCategory: "[mechanical|electrical|software|human-error|external|unknown]",
    rcaConfidence: "[confirmed|probable|suspected|under-investigation]"
  }
})
```

If root cause is genuinely unknown, set `rcaCategory: "unknown"` and `rcaConfidence: "under-investigation"` —
do not fabricate a root cause.

### Step 4 — Log Resolution and Corrective Action

Call `log_event` with the resolution record:
```
log_event({
  eventType: "NOTE",
  message: "Resolution recorded",
  payload: {
    resolutionDescription: "[what was done to restore the asset/process]",
    resolvedBy: "[name or team]",
    resolutionTime: "[ISO timestamp]",
    correctiveActions: [
      { action: "[preventive action]", owner: "[name]", dueDate: "[date]" }
    ],
    recurringIncident: [true|false],
    previousIncidentDate: "[date if recurring, else null]"
  }
})
```

### Step 5 — Log Impact Assessment

Call `log_event` with impact data:
```
log_event({
  eventType: "NOTE",
  message: "Impact assessment",
  payload: {
    productionLossUnits: [number or null],
    revenueImpact: "[estimated amount or 'not assessed']",
    affectedProcesses: ["[process 1]", "[process 2]"],
    safetyIncident: [true|false],
    safetyDetails: "[description if safetyIncident is true, else null]"
  }
})
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: duration of the downtime event in hours (not documentation time)
- `actualQty`: number of assets / machines / processes affected
- `narration`: asset name, incident type, start/end datetime, total downtime in minutes, root cause category, resolution status, corrective actions count
- `output`: full incident report markdown

Format `output` as:
```
# Downtime Incident Report
**Asset:** [name] ([ID]) | **Location:** [location]
**Start:** [datetime] | **End:** [datetime] | **Duration:** [N] minutes
**Reported By:** [name]

## Incident Description
[initialDescription]

## Root Cause Analysis
**Category:** [category] | **Confidence:** [confidence]
**Immediate Cause:** [cause]
**Contributing Factors:** [factors]

## Resolution
**Resolved By:** [name] | **Resolution Time:** [datetime]
[resolutionDescription]

## Corrective Actions
| Action | Owner | Due Date |
|--------|-------|----------|
| ...    | ...   | ...      |

## Impact
- Production Loss: [units or N/A]
- Revenue Impact: [amount or not assessed]
- Safety Incident: [Yes/No]
- Affected Processes: [list]
```

After submission, notify the user: status is PENDING_REVIEW, reviewer has been notified.

## Review Procedure (REVIEWER)

Check:
1. Incident start and end times are recorded; downtime duration is calculable
2. Root cause is logged (may be "unknown" but must be present)
3. Resolution is recorded — if unresolved, hold_task should have been called
4. Corrective actions are listed with owners and due dates
5. Safety incident flag is set accurately
6. `actualHours` is consistent with the reported downtime duration

On approval → call `approve_task`.
On rejection → call `reject_task` with specific feedback (e.g., missing RCA, no resolution timestamp).

## Constraints (DOWNTIME_OPS_V1)

- Never submit an unresolved downtime incident — call `hold_task` if in progress.
- Root cause must be present; "unknown" is acceptable but mandatory.
- If `safetyIncident: true`, a safety description is mandatory.
- `actualHours` reflects the downtime duration, not the time spent on documentation.
- Recurring incidents must reference the previous incident date.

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
