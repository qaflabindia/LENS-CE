---
name: github-analytics
description: >
  This skill should be used when the user asks to "analyse this GitHub export",
  "review these GitHub issues", "produce a PR report from GitHub",
  "summarise GitHub pull requests", "analyse this GitHub repository data",
  "review open GitHub issues", "produce a sprint report from GitHub",
  "analyse merged PRs", "review this GitHub activity export",
  "summarise contributor activity from GitHub",
  "produce a repository health report from GitHub",
  or "review this GitHub issues CSV".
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
      - validate_file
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

# GitHub Integration Skill

## Purpose

Processes GitHub data exported as JSON or CSV — issues, pull requests, commits,
and contributor activity. Produces sprint reports, PR summaries, issue triage
outputs, and repository health reports. Works from uploaded data exports rather
than live API calls.

## How to Export GitHub Data

If the user needs to obtain the data:
- **Issues**: GitHub → Issues tab → Filter as needed → use `gh issue list --json` or export via third-party tool
- **Pull Requests**: `gh pr list --json number,title,state,author,createdAt,mergedAt,labels`
- **Repository stats**: GitHub → Insights → Traffic / Contributors → export or screenshot
- **Bulk export**: GitHub API: `GET /repos/{owner}/{repo}/issues?state=all` → save as JSON

## GitHub Data Concepts

| Concept | Key fields |
|---------|-----------|
| Issue | number, title, state (open/closed), labels, assignees, milestone, createdAt, closedAt |
| Pull Request | number, title, state (open/closed/merged), author, reviewers, mergedAt, labels |
| Commit | sha, author, message, date, files changed |
| Milestone | title, dueOn, openIssues, closedIssues |
| Label | name, color — used for type/priority classification |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`. For CSV files, also call `validate_file`.

If no files uploaded:
```
hold_task({ reason: "No GitHub export files found. Export data using the GitHub CLI (gh issue list --json ... > issues.json) or API and upload the file." })
```

Detect data type from file content:
- `number` + `title` + `state` + (`merged_at` or `pull_request`) → Pull Requests
- `number` + `title` + `state` + `labels` (no PR fields) → Issues
- `sha` + `commit` + `author` → Commits

Log:
```
log_event({ eventType: "PROGRESS", message: "GitHub data identified",
  payload: { dataType: "issues|prs|commits|mixed", recordCount: [N] }})
```

### Step 2 — Produce Report

Determine report type from task description.

**PR Summary:**
```
# Pull Request Report — [Repository]
**Period:** [date range] | **Total PRs:** [N]

## Summary
| State | Count | % |
|-------|-------|---|
| Merged | [N] | [%] |
| Open | [N] | [%] |
| Closed (unmerged) | [N] | [%] |

## Merged PRs
| # | Title | Author | Merged at | Labels |
|---|-------|--------|-----------|--------|
| [N] | [title] | [author] | [date] | [labels] |

## Open PRs (oldest first)
| # | Title | Author | Open since | Days open |
|---|-------|--------|-----------|-----------|
| [N] | [title] | [author] | [date] | [N] |

## Stale PRs (open > 14 days)
| # | Title | Author | Days open |
|---|-------|--------|-----------|

## Review activity
| Author | PRs merged | PRs open | Avg days to merge |
|--------|-----------|---------|------------------|
```

**Issue Triage:**
```
# Issue Triage — [Repository]
**Total issues:** [N] | **Date:** [today]

## By State
| State | Count | % |
|-------|-------|---|
| Open | [N] | [%] |
| Closed | [N] | [%] |

## Open Issues by Label
| Label | Count |
|-------|-------|
| [label] | [N] |

## Oldest Open Issues
| # | Title | Days open | Labels | Assignee |
|---|-------|-----------|--------|---------|
| [N] | [title] | [N] | [labels] | [name or unassigned] |

## Milestone Progress
| Milestone | Open | Closed | Due | % done |
|-----------|------|--------|-----|--------|
| [milestone] | [N] | [N] | [date] | [%] |

## Recommendations
- [Issues that should be closed as stale]
- [Labels or milestones missing from high-priority issues]
```

**Repository Health:**
```
# Repository Health — [Repository]
**Date:** [today]

## Activity Summary
| Metric | Value |
|--------|-------|
| Open issues | [N] |
| Open PRs | [N] |
| Stale PRs (>14d) | [N] |
| Issues closed this month | [N] |
| PRs merged this month | [N] |

## Health Signals
| Signal | Status | Note |
|--------|--------|------|
| Open PR age | ✅ Healthy / ⚠️ Stale PRs present | [detail] |
| Issue backlog | ✅ Managed / ⚠️ Growing | [detail] |
| Contributor spread | ✅ Distributed / ⚠️ Single contributor | [detail] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "GitHub report produced",
  payload: { reportType: "[type]", recordsAnalyzed: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[data filename]", "both", "GitHub [report type] — [repository]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total records (issues/PRs) processed
- `narration`: repository, data type, record count, report type, key health signals
- `output`: complete report as markdown

## Review Procedure (REVIEWER)

Check:
1. Data type correctly identified (issues vs PRs vs commits)
2. Counts are consistent — open + closed = total
3. Stale items are flagged
4. No fabricated issue numbers or titles
5. Recommendations are specific to the data, not generic

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate issue/PR numbers, titles, or authors.
- If assignee data is absent from the export, note `[Assignee data not in export]`.
- Stale threshold: PRs open > 14 days, issues open > 30 days (adjustable via task description).
- `actualQty` = total records processed from the export.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
validate_file(filename?: string) → { passed, errorCount, warningCount, checks[], summaryText }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
