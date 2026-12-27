---
name: tdd-workflow
description: >
  This skill should be used when the user asks to "apply TDD to this feature",
  "write tests first for this spec", "do test-driven development on this",
  "produce a TDD workflow for this feature", "write failing tests first",
  "apply red-green-refactor to this", "TDD this implementation",
  "produce test specifications before code", "write the tests before the implementation",
  "produce a test-first development plan", "apply test-first approach to this feature",
  or "produce TDD artifacts for this specification".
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

# TDD Workflow Skill

## Purpose

Applies a test-driven development workflow to an uploaded specification or
feature description. Produces test specifications first (the "red" phase),
then a minimal implementation to make those tests pass (the "green" phase),
then refactoring notes. Output is code text — not executed.

## TDD Cycle

```
RED   → Write failing test specifications
GREEN → Write minimal implementation to pass the tests
REFACTOR → Identify and apply clean-up improvements
```

## Test Types to Cover

| Test type | What it validates |
|-----------|-----------------|
| Happy path | The primary success scenario |
| Edge cases | Boundary values, empty inputs, maximum sizes |
| Error cases | Invalid inputs, missing data, type mismatches |
| Integration | How this unit interacts with its dependencies |
| Regression | Known bugs that should not reappear |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

Look for:
- Feature specification or requirements
- Existing interface/type definitions
- Acceptance criteria or user stories
- Existing test patterns in the codebase

If no specification and insufficient task description:
```
hold_task({ reason: "No specification provided. Describe what the feature should do — input, output, and edge cases — or upload a spec document." })
```

Determine:
- **Language** — from uploaded code or task description
- **Test framework** — Jest, pytest, RSpec, Go testing, etc. (or "framework-agnostic")
- **Scope** — what specifically to TDD

Log:
```
log_event({ eventType: "PROGRESS", message: "TDD scope assessed",
  payload: { language: "[lang]", framework: "[framework]", testableUnits: [N] }})
```

### Step 2 — RED Phase: Write Tests First

Produce test specifications that will fail until implementation exists.
Tests must be specific, runnable, and use realistic values.

```
## RED Phase — Failing Test Specifications

### Test suite: [unit/function/module name]

\`\`\`[language]
[Test code — all tests should describe expected behaviour.
Use descriptive test names: "returns null when input is empty",
not "test1" or "it works".]
\`\`\`

### Test inventory
| # | Test name | Type | What it asserts |
|---|-----------|------|----------------|
| 1 | [test name] | Happy path / Edge / Error / Integration | [assertion] |

**Tests written:** [N] | **Happy path:** [N] | **Edge cases:** [N] | **Error cases:** [N]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "RED phase complete",
  payload: { testsWritten: [N], happyPath: [N], edgeCases: [N], errorCases: [N] }})
```

### Step 3 — GREEN Phase: Minimal Implementation

Write the simplest implementation that makes all tests pass.
No premature optimization, no extra features.

```
## GREEN Phase — Minimal Implementation

\`\`\`[language]
[Implementation code — minimal to pass the tests above.
Flag: "This passes tests N1–N8. Tests N9–N10 require additional steps."]
\`\`\`

### Implementation notes
- [Design decision made]
- [Simplification made in GREEN that will be addressed in REFACTOR]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "GREEN phase complete",
  payload: { implementationLines: [N] }})
```

### Step 4 — REFACTOR Phase: Clean Up

Identify improvements to make without changing behaviour (all tests still pass).

```
## REFACTOR Phase — Improvement Plan

| # | Refactor | Location | Why | Risk |
|---|---------|---------|-----|------|
| 1 | [what to refactor] | [function/file] | [why it's better] | Low / Medium |

### Refactored implementation (if changes are minor)
\`\`\`[language]
[Updated code after refactoring]
\`\`\`
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total tests written
- `narration`: feature, language, framework, test count breakdown (happy/edge/error), refactor items identified
- `output`: complete TDD output (RED + GREEN + REFACTOR) as markdown

## Review Procedure (REVIEWER)

Check:
1. RED phase tests are specific and would genuinely fail before implementation
2. Test names are descriptive — no `test1`, `it works`, etc.
3. GREEN phase is minimal — no gold-plating or extra features
4. REFACTOR phase identifies real improvements (not just formatting)
5. Error case tests are present

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never execute code — produce all phases as text output.
- GREEN implementation must be strictly minimal — only what the tests require.
- `actualQty` = total number of test cases written.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
