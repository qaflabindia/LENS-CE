---
name: linear-analytics
description: >
  This skill should be used when the user asks to "review Linear issues",
  "analyse this Linear export", "summarise the issues in Linear",
  "produce a sprint report from Linear", "review the backlog from Linear",
  "process Linear issue data", "summarise open Linear issues",
  "produce a project status report from Linear issues",
  "review Linear tickets", "analyse Linear project data",
  or "produce a report from Linear issue exports".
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

# Linear Issue Management Skill

## Purpose

Processes Linear issue data exported from Linear or provided as structured files.
Produces sprint reports, backlog analysis, project status summaries, team
workload views, and issue triage outputs. Works with CSV/JSON exports from
Linear and structured text descriptions of issue states.

## Linear Data Concepts

| Concept | Description |
|---|---|
| Issue | A unit of work with ID (e.g. ENG-123), title, status, priority, assignee |
| Status types | `triage`, `backlog`, `unstarted`, `started`, `completed`, `canceled` |
| Priority | 0=None, 1=Urgent, 2=High, 3=Medium, 4=Low |
| Cycle / Sprint | A time-boxed set of issues |
| Project | A collection of related issues with a goal |
| Team | A group of people working on issues together |

## How to Export from Linear

If the user needs to obtain the data:
- **Issues CSV**: Linear → Issues view → Filter as needed → Export → CSV
- **Cycles**: Linear → Cycles → Select cycle → Export
- **Project**: Linear → Projects → Select → Export

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Data

Call `claim_task`. Call `list_shared_files`.

Identify uploaded files (`.csv`, `.json`, `.txt` issue lists).
If none uploaded:
```
hold_task({ reason: "No Linear export files found. Export issues from Linear (Issues view → Export → CSV) and upload the file." })
```

Call `validate_file` on CSV files to check structure:
```
validate_file("[filename.csv]")
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Linear data identified",
  payload: { files: [N], format: "csv|json|text" }})
```

### Step 2 — Read and Parse

Call `read_shared_file` on each data file. Extract:
- Issue list with: ID, title, status, priority, assignee, team, labels, cycle
- Total counts by status and priority
- Assignee distribution
- Blocked issues (if flagged)

Log:
```
log_event({ eventType: "PROGRESS", message: "Linear data parsed",
  payload: { totalIssues: [N], teams: ["[team1]"], statusBreakdown: { started: N, backlog: N } }})
```

### Step 3 — Produce the Requested Output

**Sprint / Cycle Report:**
```
# Sprint Report — [Cycle Name or Date Range]
**Team:** [team] | **Period:** [dates] | **Total issues:** [N]

## Summary
| Status | Count | % |
|--------|-------|---|
| Completed | [N] | [%] |
| In Progress | [N] | [%] |
| Not Started | [N] | [%] |
| Cancelled | [N] | [%] |

## Completed This Sprint
| ID | Title | Assignee | Priority |
|----|-------|----------|---------|
| ENG-123 | [title] | [name] | [priority] |

## Carried Over (Started but not completed)
| ID | Title | Assignee | Days in progress |
|----|-------|----------|-----------------|
| ENG-124 | [title] | [name] | [N] |

## Not Started
| ID | Title | Assignee | Priority |
|----|-------|----------|---------|
| ENG-125 | [title] | [name] | [priority] |

## Velocity
**Completed:** [N] issues | **Target:** [N if known] | **Completion rate:** [%]

## Blockers / Risks
- [Any issue marked blocked or at risk]
```

**Backlog Analysis:**
```
# Backlog Analysis — [Team]
**Total backlog:** [N] issues | **Date:** [today]

## Priority Breakdown
| Priority | Count | % |
|----------|-------|---|
| Urgent | [N] | [%] |
| High | [N] | [%] |
| Medium | [N] | [%] |
| Low / None | [N] | [%] |

## By Assignee
| Assignee | Open issues | Urgent | High |
|----------|------------|--------|------|
| [name] | [N] | [N] | [N] |

## Oldest Open Issues (potential staleness)
| ID | Title | Days open | Priority |
|----|-------|-----------|---------|
| [ID] | [title] | [N] | [priority] |

## Triage Recommendations
- [Issues that should be prioritised based on age + priority]
- [Issues that appear stale and may need closing or re-scoping]
```

**Project Status:**
```
# Project Status — [Project Name]
**Team:** [team] | **Status:** [On track / At risk / Delayed] | **Date:** [today]

## Progress
**Completed:** [N] / [total] issues ([%])

[Progress bar representation]
█████████░░░░░░░░░░░ 45% complete

## Milestone Status
| Milestone | Target | Status | Issues remaining |
|-----------|--------|--------|-----------------|
| [name] | [date] | ✅ On track / ⚠️ At risk | [N] |

## Open Issues by Priority
[Same table as backlog analysis]

## Risks
- [Any issues blocking progress or approaching deadlines]
```

### Step 4 — Generate Report

Call `generate_report` on the CSV file:
```
generate_report("[issues.csv]", "both", "Linear [sprint/backlog/project] report")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues processed
- `narration`: team, report type (sprint/backlog/project), total issues, completion rate, top risks
- `output`: complete report as markdown

## Review Procedure (REVIEWER)

Check:
1. Issue counts sum correctly (completed + in progress + not started + cancelled = total)
2. Priority breakdown is present for backlog analysis
3. Blocked or at-risk items are surfaced
4. Report type matches task request (sprint vs backlog vs project)
5. No fabricated issue IDs or titles

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate issue IDs, titles, or assignees — use only data from uploaded files.
- If assignee data is missing from the export, note `[Assignee data not in export]`.
- Priority must use Linear's scale (Urgent/High/Medium/Low/None) — do not re-label.
- `actualQty` = total number of issues processed from the export.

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
