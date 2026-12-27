---
name: github-pr-review-session
description: >
  This skill should be used when the user asks to "review this pull request",
  "do a code review on this PR", "review this diff", "produce a PR review",
  "review this patch file", "code review these changes",
  "review this PR and produce comments", "give me a structured PR review",
  "produce a review for this pull request", "review these code changes",
  "check this PR for issues", "give a reviewer verdict on this PR",
  or "produce line-by-line review comments for this diff".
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

# GitHub PR Review Session Skill

## Purpose

Conducts a structured code review of an uploaded diff or patch file.
Produces organised review comments by file, a verdict (approve / request changes /
comment-only), and a summary of the review for the PR author. Output is
formatted for posting directly to GitHub or sharing with the author.

## Review Focus Areas

| Area | What to check |
|------|--------------|
| Correctness | Logic errors, off-by-one, null handling, edge cases |
| Security | OWASP issues — injection, auth gaps, secrets in code |
| Design | Appropriate abstractions, no over-engineering, no god functions |
| Tests | Coverage gaps, missing edge case tests, test quality |
| Readability | Naming clarity, function length, unnecessary complexity |
| Performance | N+1 queries, missing indexes, large in-memory operations |
| API contract | Breaking changes, backward compatibility, versioning |
| Documentation | Missing or outdated doc comments for public interfaces |

## Comment Severity Levels

| Level | Meaning | Must be resolved before merge? |
|-------|---------|-------------------------------|
| BLOCKER | Must be fixed — correctness or security issue | Yes |
| CONCERN | Should be fixed — significant quality issue | Recommended |
| SUGGESTION | Worth considering — improvement, not critical | Author's call |
| PRAISE | Good pattern worth acknowledging | N/A |
| QUESTION | Needs clarification — not necessarily a problem | Yes (needs response) |
| NITS | Minor style or formatting — lowest priority | No |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files:
- Diff / patch file (`.diff`, `.patch`) → primary review material
- PR description (`.md` or `.txt`) → context for why changes were made
- Test files → coverage assessment
- Spec / issue → acceptance criteria to verify against

If no diff or code file uploaded:
```
hold_task({ reason: "No diff or code provided for review. Upload a .diff file, .patch file, or the source files to review." })
```

Note files changed, lines added/removed, components affected.

Log:
```
log_event({ eventType: "PROGRESS", message: "PR review inputs loaded",
  payload: { filesChanged: [N], linesAdded: [N], linesRemoved: [N] }})
```

### Step 2 — Review Each File

For each changed file, scan across all review focus areas.
Record every finding with file, location, level, and comment.

Log progress:
```
log_event({ eventType: "PROGRESS", message: "File reviewed",
  payload: { file: "[name]", findings: [N] }})
```

### Step 3 — Produce the Review

```
# PR Review — [PR title or topic]
**Files reviewed:** [N] | **Lines changed:** +[N] -[N]
**Review date:** [today]

---

## Verdict
**[APPROVE / REQUEST CHANGES / COMMENT]**

[2–3 sentences: overall quality assessment, main concern (if any), overall tone]

---

## Review Summary
| Level | Count |
|-------|-------|
| BLOCKER | [N] |
| CONCERN | [N] |
| SUGGESTION | [N] |
| QUESTION | [N] |
| PRAISE | [N] |
| NITS | [N] |

---

## Review Comments

### [filename1]

#### BLOCKER — [short title]
**Location:** [function name or line range]
**Issue:** [what is wrong]
**Evidence:**
\`\`\`[language]
[relevant code snippet]
\`\`\`
**Recommendation:** [specific fix]

---

#### CONCERN — [short title]
**Location:** [location]
**Issue:** [issue]
**Recommendation:** [fix]

---

#### SUGGESTION — [short title]
**Location:** [location]
**Note:** [suggestion]

---

#### QUESTION — [short title]
**Location:** [location]
**Question:** [what needs clarification]

---

### [filename2]
[Same structure]

---

## Positive Observations
- [PRAISE: good pattern in [file] — [what is good and why]]

---

## Acceptance Criteria Check (if spec was provided)
| Criterion | Status |
|-----------|--------|
| [criterion from spec/issue] | ✅ Met / ❌ Not met / ⚠️ Partially met |

---

## For the Author
[Direct message to the author summarising what needs to change before
this can be approved. Tone: collegial, specific, no vague criticism.]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "PR review complete",
  payload: { verdict: "APPROVE|REQUEST_CHANGES|COMMENT", blockers: [N], concerns: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[diff file]", "summary", "PR review — [PR title]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total findings (all levels)
- `narration`: verdict, files reviewed, BLOCKER count, CONCERN count, overall quality assessment
- `output`: complete review as markdown

## Review Procedure (REVIEWER)

Check:
1. Verdict is justified by the findings — APPROVE with BLOCKERs is invalid
2. BLOCKER findings have concrete remediation, not just identification
3. Tone is constructive — no hostile or dismissive language
4. Praise section present if code quality warrants it
5. Secrets are masked if found in the diff (`***`)

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Verdict must be REQUEST CHANGES if any BLOCKER is present.
- Never reproduce credentials or secrets — mask with `***`.
- NITS must not inflate the finding count — keep them minimal and actionable.
- `actualQty` = total findings across all levels.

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
