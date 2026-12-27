---
name: community-pr-review
description: >
  This skill should be used when the user asks to "review this community pull request",
  "check this OSS contribution", "review this open-source PR", "evaluate this community PR",
  "review this external contributor's pull request", "check if this community contribution is ready to merge",
  "review this contributor's changes for OSS standards", "evaluate this PR for community guidelines",
  "review this open source pull request for quality", "audit this community contribution",
  "check this PR for CLA and contribution standards",
  or "review this external PR for open source acceptance".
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

# Community PR Review Skill

## Purpose

Reviews open-source community pull requests against OSS contribution standards —
covering CLA compliance, code quality, test coverage, documentation, commit hygiene,
and project conventions. Produces a structured review report with a merge readiness
verdict and explicit action items for the contributor.

---

## Review Checklist

| Category | Checks |
|---------|--------|
| **CLA / Legal** | CLA signed; no GPL-incompatible dependencies introduced; no copyrighted third-party code |
| **Commit hygiene** | Descriptive commit messages; no "WIP" or "fixup" commits; commits squashed appropriately |
| **Code quality** | Follows project style conventions; no dead code; no debug artifacts left in |
| **Tests** | New functionality has tests; existing tests pass; test coverage not reduced |
| **Documentation** | Public API changes documented; README updated if needed; CHANGELOG entry |
| **Breaking changes** | Breaking changes flagged; migration guide present if applicable |
| **Security** | No new secrets in code; no unsafe dependencies introduced |
| **Scope** | PR is focused — not mixing unrelated changes; addresses the stated issue |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (PR diff, PR description, project CONTRIBUTING.md, test reports, existing code samples).

If PR diff is missing:
```
hold_task({ reason: "No PR diff provided. Upload: the PR diff or changed files, the PR description, and the project's CONTRIBUTING.md if available." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Community PR review started",
  payload: { filesChanged: [N], linesChanged: [N] }})
```

### Step 2 — Apply Review Checklist

For each category, assess each check and produce findings.

Severity levels:
- **BLOCKER** — must be fixed before merge
- **CONCERN** — should be addressed; maintainer discretion
- **SUGGESTION** — polish; optional
- **PRAISE** — explicitly positive finding

### Step 3 — Produce Review Report

```
# Community PR Review — [PR Title / ID]
**Contributor:** [contributor name if provided]
**Merge readiness:** [READY / NEEDS CHANGES / BLOCKED]

---

## Summary

[2-3 sentences: overall quality, most significant issue or strength, and merge path]

---

## Findings

### BLOCKER (must fix before merge)
| # | Category | Finding | Location |
|---|---------|---------|---------|
| 1 | [category] | [specific issue] | [file:line or "PR description"] |

### CONCERN (should address)
| # | Category | Finding | Location |
|---|---------|---------|---------|

### SUGGESTION (optional polish)
| # | Category | Finding | Location |
|---|---------|---------|---------|

### PRAISE
| # | Category | Finding |
|---|---------|---------|

---

## CLA / Legal Status
[SIGNED / NOT SIGNED / UNCLEAR — explain what was found]

---

## Test Coverage
[Tests added: Yes/No. Tests pass: Yes/No/Unknown. Coverage change: +N% / -N% / unchanged / unknown]

---

## Breaking Change Assessment
[No breaking changes / Breaking changes found: list them and whether migration guide is present]

---

## Contributor Action Items

For the contributor to address before re-review:
1. [Action item from BLOCKER findings]
2. [Action item from CONCERN findings if flagged for contributor]

---

## Maintainer Notes

[Any maintainer-specific notes: context the maintainer needs, merge strategy recommendation,
whether to squash, whether to request rebase]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Community PR review complete",
  payload: { blockers: [N], concerns: [N], suggestions: [N], verdict: "[verdict]" }})
```

### Step 4 — Generate Report

```
generate_report("[PR diff file]", "summary", "community PR review — [PR title]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total findings count (all severity levels)
- `narration`: PR title, verdict, blockers, concerns, suggestions, CLA status
- `output`: complete review report as markdown

## Review Procedure (REVIEWER)

Check:
1. All 8 review categories assessed
2. Verdict (READY / NEEDS CHANGES / BLOCKED) is present and supported by findings
3. CLA status is addressed
4. Contributor action items are clear and actionable
5. No opinion-only findings — each finding references specific content

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Distinguish BLOCKER (hard requirement) from CONCERN (maintainer discretion) clearly.
- Do not fail a PR for style preferences unless project has an enforced style guide.
- `actualQty` = total findings across all severity levels.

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
