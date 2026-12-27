---
name: github-issue
description: >
  This skill should be used when the user asks to "create a GitHub issue",
  "draft a bug report for GitHub", "write a GitHub issue for this feature",
  "create a feature request issue", "draft a GitHub issue from this description",
  "write up this bug as a GitHub issue", "create an issue for this task",
  "produce a GitHub issue template", "draft a well-structured GitHub issue",
  "write a GitHub issue with acceptance criteria",
  or "turn this into a GitHub issue".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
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

# GitHub Issue Skill

## Purpose

Drafts well-structured GitHub issues from task descriptions, bug reports,
feature requests, or uploaded documents. Produces issues in the correct
format for the issue type — bug report, feature request, task, or epic.
Output is markdown ready to paste into GitHub.

## Issue Type Reference

| Type | When to use | Template |
|------|------------|---------|
| Bug report | Something is broken or behaving unexpectedly | Steps to reproduce, expected vs actual, environment |
| Feature request | New capability or enhancement requested | Problem statement, proposed solution, acceptance criteria |
| Task | Unit of work with a clear deliverable | Objective, definition of done, notes |
| Epic | Large initiative that will spawn child issues | Goal, scope, child issue list |
| Chore | Non-feature internal work (refactor, cleanup) | What and why |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded (error logs, spec docs, screenshots descriptions):
call `read_shared_file` on each.

Determine issue type from task description or content.

If the content is too vague to produce a meaningful issue:
```
hold_task({ reason: "Not enough information to draft an issue. Describe the bug, feature, or task clearly — include what is broken, what is expected, or what the feature should do." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Issue inputs assessed",
  payload: { issueType: "bug|feature|task|epic|chore", sourceFiles: [N] }})
```

### Step 2 — Draft the Issue

**Bug Report:**
```
## [Bug]: [Short description of the problem]

### Summary
[One sentence: what is broken and where]

### Steps to Reproduce
1. [Step 1]
2. [Step 2]
3. [Step 3]

### Expected Behaviour
[What should happen]

### Actual Behaviour
[What actually happens — include error messages or stack traces from uploaded files]

### Environment
| Item | Value |
|------|-------|
| Version / commit | [version] |
| OS / Platform | [platform] |
| Browser (if applicable) | [browser] |

### Additional Context
[Screenshots, logs, or links — note what was uploaded]

### Suggested Labels
`bug` `[component]` `[priority]`
```

**Feature Request:**
```
## [Feature]: [Short description of the feature]

### Problem Statement
[What problem does this feature solve? Who is affected?]

### Proposed Solution
[How should this feature work? Be specific.]

### Acceptance Criteria
- [ ] [Criterion 1 — observable, testable]
- [ ] [Criterion 2]
- [ ] [Criterion 3]

### Out of Scope
[What this issue explicitly does NOT cover]

### Additional Context
[Mockups, references, related issues]

### Suggested Labels
`enhancement` `[component]` `[priority]`
```

**Task:**
```
## [Task]: [Short description]

### Objective
[What needs to be done and why]

### Definition of Done
- [ ] [Done criterion 1]
- [ ] [Done criterion 2]

### Notes
[Implementation notes, constraints, or context]

### Suggested Labels
`task` `[component]`
```

**Epic:**
```
## [Epic]: [Initiative name]

### Goal
[One sentence: what this epic achieves when complete]

### Scope
**In scope:**
- [Item]

**Out of scope:**
- [Item]

### Child Issues (to be created)
- [ ] #[TBD] — [child issue title]
- [ ] #[TBD] — [child issue title]

### Success Criteria
[How we know the epic is complete]

### Suggested Labels
`epic` `[area]`
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Issue drafted",
  payload: { issueType: "[type]", criteriaCount: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of issues drafted
- `narration`: issue type(s), key details — bug location / feature goal / task objective
- `output`: complete issue draft(s) as markdown

## Review Procedure (REVIEWER)

Check:
1. Issue type matches the content
2. Bug reports have Steps to Reproduce and Expected vs Actual
3. Feature requests have Acceptance Criteria
4. Tasks have a Definition of Done
5. Suggested labels are appropriate and specific

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never invent stack traces, error messages, or version numbers not present in source material.
- Acceptance criteria must be observable and testable — avoid subjective criteria.
- `actualQty` = number of issue drafts produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
