---
name: internal-communications
description: >
  This skill should be used when the user asks to "write a status update",
  "draft a progress report", "write a 3P update", "create a team newsletter",
  "write an incident report", "draft a FAQ response", "write a management update",
  "create an internal announcement", "write a retrospective summary",
  "draft a project closure communication", "write a business update email",
  or "produce an internal communication".
version: 1.0.0
domain: communications
policy: COMMS_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - log_event
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Internal Communications Skill

## Purpose

Produces structured internal business communications for LENS tasks — covering
status updates, incident reports, FAQs, newsletters, and management briefings.
Each format has its own template and tone guidelines below.

## Format Selection

Select the format based on the task description. When ambiguous, ask the user before drafting.

| Task description signals | Use format |
|---|---|
| "3P", "progress update", "weekly update", "status report" | 3P Update |
| "newsletter", "team news", "monthly digest" | Team Newsletter |
| "incident report", "outage", "service disruption", "postmortem" | Incident Report |
| "FAQ", "frequently asked", "common questions" | FAQ Answers |
| "announcement", "policy change", "general notice" | General Communication |

---

## Format 1: 3P Update (Progress · Plans · Problems)

Use for: weekly/monthly status updates to managers or clients.

**Template:**
```
## [Project/Team Name] — [Period] Update
**Prepared by:** [name] | **Date:** [date]

### Progress (What was completed)
- [Achievement 1 — include metric if available]
- [Achievement 2]
- [Achievement 3]

### Plans (What is next)
- [Upcoming item 1 — include target date]
- [Upcoming item 2]
- [Upcoming item 3]

### Problems (Blockers and risks)
- **[Issue title]:** [Description] | **Impact:** [Low/Medium/High] | **Owner:** [name] | **ETA to resolve:** [date]
```

**Rules:**
- Progress items: past tense, specific and measurable ("Completed X, delivered Y to Z")
- Plans items: future tense, include target date
- Problems: never hide issues — if there are none, write "No blockers this period."
- Maximum 5 bullets per section; group related items

---

## Format 2: Team Newsletter

Use for: periodic team updates, company announcements, morale communications.

**Template:**
```
# [Team / Organisation] Newsletter — [Month Year]

## Highlights This Month
[2–3 sentence summary of the most important thing that happened]

## What We Shipped / Delivered
- [Item 1]
- [Item 2]

## Spotlight: [Person or Team]
[2–3 sentences recognising a contribution]

## Coming Up
- [Upcoming event or milestone 1]
- [Upcoming event or milestone 2]

## Resources and Links
- [Relevant link or document]

---
*Prepared by [name] · [date]*
```

**Rules:**
- Conversational but professional tone
- Lead with the most important news — don't bury it
- Spotlight section must be genuine, not generic praise
- Maximum 400 words total

---

## Format 3: Incident Report

Use for: service outages, process failures, quality incidents, safety events.

**Template:**
```
# Incident Report — [Incident Title]
**Severity:** [P1/P2/P3] | **Status:** [Resolved / Ongoing] | **Date:** [date]
**Prepared by:** [name]

## Summary
[2–3 sentence non-technical summary of what happened, impact, and current status]

## Timeline
| Time | Event |
|------|-------|
| [HH:MM] | [Event description] |
| [HH:MM] | [Event description] |

## Root Cause
[Clear statement of the primary root cause — be specific, not vague]

## Impact
- **Affected:** [systems, users, processes]
- **Duration:** [start → end]
- **Business impact:** [quantify if possible]

## Resolution
[What was done to resolve the incident]

## Corrective Actions
| Action | Owner | Due Date |
|--------|-------|----------|
| [action] | [name] | [date] |

## Lessons Learned
- [What we would do differently]
```

**Rules:**
- Never assign blame to individuals by name — attribute to systems/processes
- Timeline must be accurate — use `hold_task` if actual timestamps are unavailable
- "Root cause" must be specific — "human error" alone is not acceptable
- Every corrective action must have an owner and due date

---

## Format 4: FAQ Answers

Use for: responding to repeated questions, onboarding guides, policy clarifications.

**Template (per question):**
```
### Q: [Question as the user would ask it]

**A:** [Direct answer in plain language — 2–4 sentences maximum]

> **Key point:** [One-line takeaway for readers who skim]

*Related questions: [link to related FAQ items if any]*
```

**Rules:**
- Write the question as the user would actually ask it — not the sanitised policy version
- Answer leads with the direct response — never with context or background
- No jargon — write for the least technical reader in the audience
- If the answer depends on a condition, use "If [X], then [Y]. If [Z], then [W]." format

---

## Format 5: General Communication / Announcement

Use for: policy changes, org announcements, process updates, general notices.

**Template:**
```
**To:** [Audience]
**From:** [Sender / Team]
**Subject:** [Clear subject line — state the change, not just the topic]
**Date:** [date]

[Opening paragraph: What is changing and why — 2 sentences max]

[Body: What the audience needs to know or do — use bullet points for actions]

[Closing: Next steps, contact for questions, effective date]
```

**Rules:**
- Subject line states the change: "New expense approval process from 1 June" not "Expense update"
- Opening paragraph answers: what is changing, when, and why — in that order
- If action is required — make it explicit: "**Action required by [date]:** [what to do]"
- End with a single clear contact or channel for questions

---

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Format

Call `claim_task`. Identify the communication format from the task description (table above).

If reference materials are needed, call `list_shared_files` → `read_shared_file`.

### Step 2 — Gather Inputs

Log what content is available vs what needs to be collected:
```
log_event({ eventType: "PROGRESS", message: "Inputs assessed",
  payload: { format: "[type]", hasSourceMaterial: [true/false], missingInputs: ["[item1]"] }})
```

If critical inputs (e.g. incident timeline, 3P data) are missing — call `hold_task`:
`"Cannot produce [format] — [specific missing input]. Provide before proceeding."`

### Step 3 — Draft Using Template

Follow the template for the selected format exactly. Do not invent a new structure.

Fill every template field. If information is unavailable, write `[TO BE CONFIRMED]` — never leave fields blank silently.

### Step 4 — Review Against Rules

Before submitting, check the format-specific rules (listed under each template above) one by one.

Log: `log_event({ eventType: "PROGRESS", message: "Draft reviewed against format rules — ready to submit" })`

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of communications produced
- `narration`: format used, audience, period covered, word count
- `output`: the complete communication as markdown

## Review Procedure (REVIEWER)

Check:
1. Correct format was used for the communication type
2. All template fields are filled (no `[TO BE CONFIRMED]` unless flagged in narration)
3. Tone is appropriate for the audience
4. Incident reports: root cause is specific; corrective actions have owners
5. 3P updates: problems section is honest

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
