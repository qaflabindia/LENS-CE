---
name: linear-issue
description: >
  This skill should be used when the user asks to "draft a Linear issue",
  "create a Linear ticket from these requirements", "write a Linear issue", "spec a Linear task",
  "produce a Linear issue from this feature request", "draft a bug ticket for Linear",
  "write a Linear issue for this feature", "create a Linear story",
  "produce a set of Linear issues from this spec", "draft Linear tickets for this work",
  "convert these requirements into Linear issues", "write a Linear epic and its child issues",
  or "produce Linear-formatted issues from this backlog".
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

# Linear Issue Skill

## Purpose

Drafts well-structured Linear issues from requirements, feature descriptions,
bug reports, or backlog items. Produces issues in Linear's recommended format:
clear title, description with context and acceptance criteria, labels, priority,
and estimate guidance. Supports single issues, batches, and epic + child issue
decomposition.

---

## Linear Issue Types

| Type | When to use | Key fields |
|------|------------|-----------|
| Feature | New capability or user-facing change | AC, estimate, label: Feature |
| Bug | Defect in existing behaviour | Steps to reproduce, expected/actual, severity |
| Improvement | Non-breaking enhancement to existing feature | Impact, AC |
| Chore | Technical debt, refactor, infra, maintenance | Scope, no user-facing AC |
| Epic | Container for a multi-issue initiative | Goal, child issues list |

## Linear Priority Scale

| Priority | When to use |
|---------|------------|
| Urgent | Production incident; blocks release |
| High | Sprint commitment; customer-impacting |
| Medium | Planned work; next 1-2 sprints |
| Low | Nice to have; backlog |
| No priority | Triage needed |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (requirements docs, feature specs, bug reports, existing tickets for style reference).

If requirements are too vague to produce acceptance criteria:
```
hold_task({ reason: "Requirements too vague. Describe: what the feature/bug is, who it affects, and what done looks like. Even one sentence of acceptance criteria is enough to start." })
```

Determine:
- Issue type(s) needed
- Whether decomposition into epic + children is appropriate
- Priority from urgency/impact signals in the text

Log:
```
log_event({ eventType: "PROGRESS", message: "Linear issue drafting started",
  payload: { issueCount: [N], types: ["[type]"], hasEpic: [bool] }})
```

### Step 2 — Draft Linear Issues

For each issue:

```
---
## [Issue Title — verb + noun, ≤60 characters]

**Type:** [Feature / Bug / Improvement / Chore / Epic]
**Priority:** [Urgent / High / Medium / Low]
**Labels:** [label list, e.g. "Frontend", "Auth", "Performance"]
**Estimate:** [1 / 2 / 3 / 5 / 8 points — or "Needs estimate"]
**Parent epic:** [epic title — or "None"]

### Description

[2-4 sentences of context: why this matters, what the current state is, and what outcome is desired.
Write for an engineer picking this up cold — no assumed context.]

### Acceptance Criteria

- [ ] [Specific, testable criterion 1]
- [ ] [Specific, testable criterion 2]
- [ ] [Specific, testable criterion 3]

### Out of scope

[What this issue intentionally does NOT cover — prevents scope creep]
*(If nothing specific: omit this section)*

### Technical notes

[Implementation hints, relevant files, known constraints — or omit if none]

### Steps to reproduce (bugs only)

1. [Step 1]
2. [Step 2]
3. [Expected: …]
4. [Actual: …]

---
```

**Epic format (when decomposing into an initiative):**

```
---
## [Epic Title — initiative name]

**Type:** Epic
**Priority:** [priority]
**Labels:** [labels]

### Goal

[1-2 sentences: what this epic achieves and why]

### Child issues

- [ ] [Child issue title 1]
- [ ] [Child issue title 2]
- [ ] [Child issue title 3]

### Definition of done

[What does the epic look like when it's fully complete]

---
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Linear issues drafted",
  payload: { issueCount: [N], epicCount: [N], types: ["[type]"] }})
```

### Step 3 — Generate Report

```
generate_report("[requirements file]", "summary", "Linear issues — [initiative or feature name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of issues drafted (epics + child issues)
- `narration`: issue count by type, epic structure if applicable, priority distribution
- `output`: all drafted issues as markdown

## Review Procedure (REVIEWER)

Check:
1. Every issue has a type, priority, and at least one acceptance criterion
2. Titles are ≤60 characters and in verb + noun form
3. Bug issues include steps to reproduce
4. Epic issues include a child issue list
5. Acceptance criteria are testable (not "it should feel good")

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Acceptance criteria must be testable — avoid subjective criteria.
- Issue titles must be ≤60 characters and start with a verb.
- Do not include estimates as commitments — mark as "Needs estimate" when uncertain.
- `actualQty` = total issues drafted (including child issues inside epics).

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
