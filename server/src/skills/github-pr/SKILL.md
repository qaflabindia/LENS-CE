---
name: github-pr
description: >
  This skill should be used when the user asks to "create a PR description",
  "write a pull request for these changes", "draft a GitHub PR",
  "produce a PR description from this diff", "write the PR body for this feature",
  "draft a pull request description", "create a PR from this branch summary",
  "write a PR template for this change", "produce a pull request with review checklist",
  "draft the PR description and testing notes",
  or "turn this feature into a pull request description".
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

# GitHub PR Creation Skill

## Purpose

Drafts a complete GitHub pull request body from uploaded diff files, branch
descriptions, or feature specifications. Produces: PR title, description,
change summary, testing checklist, reviewer guidance, and related issue links.
Output is markdown ready to paste into GitHub.

## PR Quality Principles

1. **Title = one sentence that names the change** — not "fixes stuff", not "WIP".
   Format: `[type]: [what was done]` (e.g. `feat: add CSV export to user report`).
2. **Description answers Why, not just What** — the diff shows What; the PR explains Why.
3. **Testing notes are specific** — not "tested manually" but exactly what was tested and how.
4. **Reviewer guidance reduces round trips** — flag known trade-offs and deliberate decisions.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`:
- Diff / patch file → what changed
- Feature spec or task description → why it changed
- Existing issue or ticket → links the PR to
- Test output / log → testing evidence

If no files and insufficient description:
```
hold_task({ reason: "Not enough to draft a PR. Upload a diff file, describe the changes, or provide a feature spec." })
```

Determine:
- PR type: feature / bug fix / refactor / chore / docs
- Scope: which files / components are affected
- Related issue number (if mentioned)

Log:
```
log_event({ eventType: "PROGRESS", message: "PR inputs assessed",
  payload: { prType: "[type]", filesChanged: [N], hasRelatedIssue: [true/false] }})
```

### Step 2 — Draft the PR

```
## PR: [type]: [short description of the change]

### Summary
[2–4 sentences: what changed, why, and what it achieves.
Answer: why does this PR exist?]

### Changes
| File / Component | Change type | Description |
|-----------------|------------|-------------|
| [file or component] | Added / Modified / Removed | [what changed] |

### Why this approach
[Explain any non-obvious technical decision, trade-off, or alternative considered.
If straightforward, omit this section.]

### Related
- Closes #[issue number] (if applicable)
- Related to #[issue number] (if applicable)

---

### Testing

**Test plan:**
- [ ] [Specific test case 1 — e.g. "Upload a CSV with 1000 rows — verify export completes in <5s"]
- [ ] [Specific test case 2 — e.g. "Upload malformed CSV — verify error message is user-friendly"]
- [ ] [Edge case — e.g. "Empty file — verify graceful failure"]
- [ ] [Regression — e.g. "Existing export functionality still works"]

**Test environment:** [local / staging / specify]

---

### Reviewer notes
[Any deliberate decisions the reviewer should know about:
- "I chose X over Y because of Z constraint"
- "The [component] was deliberately not touched — see comment in code"
- "Performance under load was not tested — tracked in #[issue]"
If nothing to note: omit this section.]

---

### Screenshots / demo
[Include only if relevant to UI changes — describe what to look for.
If no UI changes: omit.]

---

### Checklist
- [ ] Code reviewed by author before submitting
- [ ] Tests cover the changes
- [ ] No debug code or commented-out code left in
- [ ] Documentation updated if public API changed
- [ ] No secrets or credentials in the diff
```

Log:
```
log_event({ eventType: "PROGRESS", message: "PR description drafted",
  payload: { prType: "[type]", filesChanged: [N], testCases: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of PR descriptions drafted
- `narration`: PR type, files changed, related issue, test cases written, any noted trade-offs
- `output`: complete PR description as markdown

## Review Procedure (REVIEWER)

Check:
1. PR title follows `[type]: [description]` format
2. Summary answers Why, not just What
3. Test plan has specific, observable test cases — not generic "tested manually"
4. No secrets, tokens, or credentials mentioned
5. Reviewer notes flag deliberate decisions, not excuses

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never invent file names or change descriptions not present in source material.
- If related issue number is unknown, omit the Related section rather than inventing one.
- `actualQty` = number of PR descriptions produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
