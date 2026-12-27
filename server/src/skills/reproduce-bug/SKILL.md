---
name: reproduce-bug
description: >
  This skill should be used when the user asks to "reproduce this bug",
  "write a reproduction case for this issue", "create a minimal reproducer",
  "spec how to reproduce this bug", "document bug reproduction steps",
  "produce a reproduction recipe for this defect", "write reproduction steps for this issue",
  "create a minimal test case for this bug", "document how to trigger this bug",
  "spec a reproduction environment for this defect", "produce a bug reproduction guide",
  or "write the steps to reproduce this reported issue".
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

# Reproduce Bug Skill

## Purpose

Analyses a bug report and produces a complete, minimal reproduction recipe —
structured steps, environment requirements, minimal code or data sample, expected
vs actual behaviour, and a hypothesis for root cause. Designed to give engineers
everything they need to confirm and investigate a defect without guesswork.

---

## Reproduction Quality Criteria

| Criterion | What it means |
|----------|--------------|
| **Minimal** | Removes everything not needed to trigger the bug |
| **Deterministic** | Runs consistently — not intermittent unless the bug is inherently intermittent |
| **Self-contained** | Dependencies and setup are explicit; no hidden assumptions |
| **Verifiable** | Expected vs actual is stated so the engineer knows when they've reproduced it |
| **Isolated** | Reproduction does not depend on production data or credentials |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (bug report, error logs, stack traces, code snippets, test files).

If the bug report lacks a description of what went wrong:
```
hold_task({ reason: "Bug report incomplete. Provide: what was expected to happen, what actually happened, and any error messages or stack traces." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Bug reproduction analysis started",
  payload: { bugId: "[id or title]", hasLogs: [bool], hasStackTrace: [bool] }})
```

### Step 2 — Analyse and Produce Reproduction Recipe

Identify from the report:
- The trigger condition (what action causes the bug)
- The environment dependencies (version, config, data state)
- The failure signature (error message, wrong output, crash, hang)
- Candidate root cause from the stack trace or description

```
# Bug Reproduction Recipe — [Bug Title / ID]

---

## Bug Summary
**Symptom:** [what the user sees — error message, wrong result, crash]
**Severity:** [CRITICAL / HIGH / MEDIUM / LOW]
**Affected component:** [module, endpoint, or feature]
**Reported in:** [version / environment]

---

## Environment Requirements

| Requirement | Value |
|------------|-------|
| Runtime version | [e.g. Node 20, Python 3.11] |
| Framework version | [e.g. Express 4.18] |
| OS | [e.g. Linux x86_64 / macOS — if platform-specific] |
| Config flags | [any non-default settings needed] |
| Database state | [schema version, seed data if required] |
| Dependencies | [specific package versions if relevant] |

---

## Minimal Reproduction Steps

1. [Setup step — e.g. "Start the server with `npm run dev`"]
2. [Data step — e.g. "Create a user with email test@example.com"]
3. [Trigger step — e.g. "Send POST /api/orders with body: { ... }"]
4. [Observation step — e.g. "Observe the response / error / behaviour"]

---

## Minimal Code Sample

```[language]
// Minimal reproduction — removes all code not needed to trigger the bug
[minimal code that reliably triggers the defect]
```

*(If the bug is data-driven rather than code-driven, provide a minimal data sample instead.)*

---

## Expected vs Actual

| | Value |
|---|---|
| **Expected** | [what should happen] |
| **Actual** | [what actually happens] |
| **Error / stack trace** | [key lines from error, if present] |

---

## Intermittency Assessment
[Deterministic — always reproduces / Intermittent — reproduces ~X% of the time / Condition-dependent — reproduces only when Y]

If intermittent, suspected trigger: [describe timing, concurrency, or state condition]

---

## Root Cause Hypothesis

**Hypothesis:** [1-2 sentences: what is likely causing this, based on the symptoms and stack trace]
**Supporting evidence:** [specific lines from stack trace, logs, or code that point to this cause]
**Confidence:** [HIGH / MEDIUM / LOW]

**Suggested investigation start point:**
- File: `[file path if determinable from stack trace]`
- Function: `[function name]`
- Condition: [what condition to look for]

---

## Isolation Notes

[Any caveats about the reproduction: data requirements, race conditions, environment quirks]
[If production data is needed: describe a synthetic data substitute that triggers the same path]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Bug reproduction recipe complete",
  payload: { bugId: "[id]", stepCount: [N], confidence: "[HIGH/MEDIUM/LOW]" }})
```

### Step 3 — Generate Report

```
generate_report("[bug report file]", "summary", "bug reproduction — [bug title]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of reproduction steps
- `narration`: bug title, severity, root cause hypothesis confidence, intermittency, affected component
- `output`: complete reproduction recipe as markdown

## Review Procedure (REVIEWER)

Check:
1. Environment requirements are explicit — no "just run it" assumptions
2. Minimal code sample or data sample is present
3. Expected vs actual is stated clearly
4. Root cause hypothesis is present, even if LOW confidence
5. Intermittency is assessed

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never include production credentials or PII in reproduction recipes — use synthetic substitutes.
- Root cause hypothesis is required — mark LOW confidence if uncertain, but never omit.
- `actualQty` = number of reproduction steps.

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
