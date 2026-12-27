---
name: loom-transcript
description: >
  This skill should be used when the user asks to "analyse this video transcript",
  "summarise this screen recording", "extract action items from this Loom",
  "process this video transcript", "summarise this walkthrough recording",
  "extract insights from this meeting recording", "analyse this demo transcript",
  "produce notes from this video", "summarise this recorded session",
  "extract decisions from this video transcript", "produce a summary from this recording",
  "convert this Loom transcript to notes", "analyse this recorded walkthrough",
  or "extract key points from this video transcript".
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

# Loom Transcript Skill

## Purpose

Analyses uploaded video or screen recording transcripts (Loom, Zoom, Google Meet,
or any plain-text transcript) and produces structured notes: summary, key points,
decisions, action items, and follow-up questions. Adapts output format to the
recording type — demo walkthrough, meeting, technical review, or training session.

---

## Recording Types

| Type | Focus of analysis |
|------|------------------|
| Demo / walkthrough | Features shown, flows demonstrated, issues noted by presenter |
| Team meeting | Decisions made, action items assigned, open questions |
| Technical review | Code / design critique, blockers identified, next steps |
| Training session | Key concepts taught, exercises, reference materials mentioned |
| Customer interview | Problems mentioned, quotes, feature requests, pain points |
| Incident review | Timeline, root cause, corrective actions, owners |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (transcript text, recording description if provided).

If no transcript is provided:
```
hold_task({ reason: "No transcript provided. Upload the transcript as a text file. Most recording tools export transcripts as .txt or .vtt — paste the content into a file and upload it." })
```

Determine recording type from content (look for: agenda items → meeting; code discussion → technical review; feature demo language → demo; question/answer flow → interview).

Log:
```
log_event({ eventType: "PROGRESS", message: "Transcript analysis started",
  payload: { recordingType: "[type]", transcriptLength: [chars], speakerCount: [N] }})
```

### Step 2 — Analyse and Produce Notes

Apply the relevant analysis focus from the recording types table.

```
# Transcript Notes — [Recording Title / Subject]
**Recording type:** [type]
**Duration:** [estimated from transcript length or stated]
**Participants:** [names or roles if identifiable]
**Date:** [if stated in transcript]

---

## Summary

[3-5 sentences: what this recording covers and the main outcome or conclusion]

---

## Key Points

[Bullet list of the most important information conveyed, in order of importance.
Use the speaker's own language where possible.]

- [Key point 1]
- [Key point 2]
- [Key point 3]

---

## Decisions Made

| Decision | Context | Owner (if stated) |
|---------|---------|------------------|
| [decision] | [brief context] | [person / role / "unassigned"] |

*(If none: "No explicit decisions recorded.")*

---

## Action Items

| # | Action | Owner | Due (if stated) |
|---|--------|-------|----------------|
| 1 | [specific action] | [name / role] | [date / "not stated"] |

*(If none: "No action items identified.")*

---

## Open Questions

| Question | Raised by | Status |
|---------|----------|--------|
| [question] | [speaker] | Unresolved / To be followed up |

---

## Notable Quotes

[1-3 direct quotes that best capture the core message or a critical point.
Use the transcript's exact wording.]

> "[quote 1]" — [speaker if known]

---

## Follow-up Recommended

[Any topics that surfaced but were not fully resolved — recommend follow-up actions
or resources the participants should review.]

---

## For [Recording Type]-Specific Notes

*(Demo / walkthrough)*
**Features demonstrated:** [list]
**Issues or bugs mentioned:** [list]
**Gaps vs expectations:** [list]

*(Meeting)*
**Agenda items covered:** [list]
**Agenda items skipped:** [list]

*(Technical review)*
**Code / design areas reviewed:** [list]
**Blockers identified:** [list]

*(Customer interview)*
**Pain points:** [quoted language from customer]
**Feature requests:** [list]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Transcript analysis complete",
  payload: { recordingType: "[type]", actionItems: [N], decisions: [N], keyPoints: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[transcript file]", "summary", "transcript notes — [recording title]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total structured items (key points + decisions + action items + open questions)
- `narration`: recording type, duration estimate, participant count, action item count, decision count
- `output`: complete transcript notes as markdown

## Review Procedure (REVIEWER)

Check:
1. Recording type is identified
2. Summary is 3-5 sentences and covers main outcome
3. Action items are specific and attributed (owner stated where determinable)
4. Decisions are distinct from action items
5. At least one notable quote if the transcript is conversational

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Preserve the speaker's language in quotes — do not paraphrase quotes.
- Action items must be specific and actionable — never "discuss further" without context.
- `actualQty` = total structured items (key points + decisions + action items + open questions).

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
