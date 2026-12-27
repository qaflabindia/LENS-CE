---
name: taskflow
description: >
  This skill should be used when the user asks to "create a task plan",
  "break this down into tasks", "design a workflow for this project",
  "orchestrate these steps into a workflow", "plan the tasks for this",
  "produce a task breakdown", "create a step-by-step plan",
  "design a multi-step workflow", "build a task dependency plan",
  "map out the work for this initiative", "workflow planning for this project",
  or "sequence these tasks into a workflow".
version: 1.0.0
domain: operations
policy: OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - delegate_steps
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

# Task Workflow Orchestration Skill

## Purpose

Decomposes a project, initiative, or complex goal into a structured,
sequenced task plan with dependencies, effort estimates, owners, and
priority ordering. Produces a workflow ready for assignment in a task
management system. Use `taskflow-inbox-triage` when the input is an
unordered backlog or inbox; use this skill to design workflows from
a goal or brief.

## Workflow Design Principles

1. **One outcome per task** — a task must have a clear done state.
2. **Explicit dependencies** — state which tasks block others.
3. **Sequential where necessary, parallel where possible** — don't serialize
   tasks that can run in parallel.
4. **Effort ≠ duration** — separate task effort (hours) from calendar duration
   (days, which includes wait time and reviews).
5. **No orphan tasks** — every task connects to a milestone or deliverable.

## Task Priority Framework

| Priority | When to assign |
|----------|---------------|
| P1 — Critical | Blocks other tasks; on the critical path |
| P2 — High | Required for the milestone; no blocker |
| P3 — Normal | Important but not blocking |
| P4 — Low | Nice to have; can be deferred |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Gather Context

Call `claim_task`. Call `list_shared_files`.

If files uploaded (brief, requirements doc, project notes):
call `read_shared_file` on each to extract scope and constraints.

If insufficient information to design a workflow:
```
hold_task({ reason: "Goal is unclear. Provide a project brief, requirements document, or description of the desired outcome, timeline, and team." })
```

Extract:
- **Goal** — what does success look like?
- **Scope** — what is in / out?
- **Constraints** — deadlines, resources, dependencies
- **Team / roles** — who is involved?

Log:
```
log_event({ eventType: "PROGRESS", message: "Project scope extracted",
  payload: { goal: "[one sentence]", constraints: ["[constraint 1]"], teamSize: [N] }})
```

### Step 2 — Design the Workflow

Identify phases (logical groupings of work), tasks within each phase,
and dependencies between tasks. Assign effort, priority, and owner role.

Produce the workflow plan:

```
# Workflow Plan — [Project / Initiative Name]
**Goal:** [one sentence outcome statement]
**Timeline:** [target completion or phases]
**Team roles:** [roles involved]

---

## Phase 1 — [Phase Name]
**Purpose:** [what this phase achieves]

| # | Task | Owner role | Effort | Priority | Depends on |
|---|------|-----------|--------|----------|------------|
| 1.1 | [task title] | [role] | [Xh] | P[N] | — |
| 1.2 | [task title] | [role] | [Xh] | P[N] | 1.1 |

**Phase exit criteria:** [what must be true before Phase 2 begins]

---

## Phase 2 — [Phase Name]
**Purpose:** [what this phase achieves]

| # | Task | Owner role | Effort | Priority | Depends on |
|---|------|-----------|--------|----------|------------|
| 2.1 | [task title] | [role] | [Xh] | P[N] | 1.2 |

**Phase exit criteria:** [criteria]

---

## Parallel Workstreams (if any)

Tasks that can run concurrently with Phase [N]:
- [task] — [owner role] — [Xh]

---

## Critical Path

[List the sequence of tasks where any delay delays the whole project]
1 → 1.2 → 2.1 → [final task]

**Critical path duration:** [N] days (assuming [assumptions])

---

## Summary

| Metric | Value |
|--------|-------|
| Total tasks | [N] |
| Total effort estimate | [Nh] |
| Critical path tasks | [N] |
| P1 (blocking) tasks | [N] |
| Phases | [N] |

## Risks and Assumptions
- [Risk or dependency that could affect the plan]
- [Assumption made when estimating effort]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Workflow plan produced",
  payload: { phases: [N], totalTasks: [N], criticalPathLength: [N] }})
```

### Step 3 — Delegate (if applicable)

If the task specifies that sub-tasks should be assigned to agents,
call `delegate_steps` with the phase tasks as structured steps.

### Step 4 — Generate Report

```
generate_report("[source brief file or 'workflow-plan']", "both", "task workflow — [project name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total tasks in the workflow
- `narration`: project name, phases, total tasks, critical path length, key risks
- `output`: complete workflow plan as markdown

## Review Procedure (REVIEWER)

Check:
1. Every task has a clear done state implied by its title
2. Dependencies are explicit — no implicit sequencing
3. Critical path is identified
4. No tasks without an owner role
5. Phase exit criteria are stated

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (OPS_V1)

- Effort estimates are rough orders of magnitude — always note assumptions.
- Never assign tasks to named individuals — use role labels only.
- If scope is unclear, hold and ask rather than guess.
- `actualQty` = total number of tasks in the workflow plan.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
delegate_steps(steps: object[]) → { ok: boolean }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
